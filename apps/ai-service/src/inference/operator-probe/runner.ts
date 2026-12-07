import { randomUUID, type KeyObject } from 'node:crypto';
import { authorizeGuidance } from '../approved-guidance-input';
import {
  createOpenAiResponsesAdapter,
  serializeOpenAiResponsesBody,
} from '../openai-responses.adapter';
import {
  createOperatorOutboundCoordinator,
  type ExecutionPolicy,
  type PolicySnapshot,
} from '../outbound-execution';
import { createProbeEgress, type ProbeTransport } from './egress';
import { grantMessage, sha256, verifyOperatorGrant, type OperatorProbeGrant } from './grant';
import type { createProbeLedger, ProbeClaim, ProbeOutcome } from './ledger';

export interface ProbeConfiguration {
  readonly grant: Readonly<OperatorProbeGrant>;
  readonly policy: Readonly<ExecutionPolicy>;
  readonly question: string;
  readonly maxEnvelopeBytes: number;
}

export function activationFingerprint(config: ProbeConfiguration) {
  const { policy, grant, maxEnvelopeBytes } = config;
  return sha256(
    JSON.stringify([
      grantMessage(grant),
      maxEnvelopeBytes,
      [
        policy.catalogVersion,
        policy.entryId,
        policy.purpose,
        policy.contentSha256,
        policy.enabled,
        policy.revision,
        policy.validFromMs,
        policy.expiresAtMs,
        policy.provider,
        policy.model,
        policy.pricingRevision,
        policy.currency,
        policy.timeoutMs,
        policy.maxInputBytes,
        policy.maxResponseBytes,
        policy.maxInputTokens,
        policy.maxOutputTokens,
        policy.inputCostMicrosPerToken,
        policy.outputCostMicrosPerToken,
        policy.maxCostMicros,
      ],
    ]),
  );
}

interface Dependencies {
  readonly issuer: Readonly<{ id: string; publicKey: KeyObject }>;
  readonly ledger: ReturnType<typeof createProbeLedger>;
  readonly transport: ProbeTransport;
  readonly apiKey: string;
}

type RunResult =
  | Readonly<{ status: 'denied' }>
  | Readonly<{ status: 'recorded'; evidence: ProbeOutcome }>
  | Readonly<{ status: 'audit_unavailable' }>;

const denied = Object.freeze({ status: 'denied' as const });
const unknownUsage = Object.freeze({ status: 'unknown' as const });

/** Unwired. Only an independently authenticated relay host may supply the operator identity. */
export async function runOperatorProbe(
  config: ProbeConfiguration,
  dependencies: Dependencies,
  operatorId: string,
  signature: string,
  callerSignal: AbortSignal,
): Promise<RunResult> {
  let claimed = false;
  let closeTransport: (() => void) | undefined;
  try {
    const grant = Object.freeze({ ...config.grant });
    const policy = Object.freeze({ ...config.policy });
    const { question, maxEnvelopeBytes } = config;
    const { issuer, ledger, transport, apiKey } = dependencies;
    const now = Date.now();
    const signal = AbortSignal.any([callerSignal, transport.emergencyStop]);
    if (
      signal.aborted ||
      !verifyOperatorGrant(signature, grant, issuer, operatorId, now) ||
      policy.provider !== 'openai' ||
      policy.revision !== grant.policyRevision ||
      policy.model !== grant.model ||
      policy.pricingRevision !== grant.pricingRevision ||
      policy.contentSha256 !== grant.contentSha256 ||
      policy.currency !== 'USD' ||
      policy.expiresAtMs !== grant.activationExpiresAtMs ||
      policy.maxCostMicros !== grant.budgetMicros ||
      transport.project !== grant.project
    )
      return denied;

    const approved = authorizeGuidance(question, now);
    if (!approved || approved.binding.contentSha256 !== grant.contentSha256) return denied;

    const fingerprint = activationFingerprint({ grant, policy, question, maxEnvelopeBytes });
    const holdMicros =
      policy.maxInputTokens * policy.inputCostMicrosPerToken +
      policy.maxOutputTokens * policy.outputCostMicrosPerToken;
    const claim: ProbeClaim = Object.freeze({
      operationId: grant.operationId,
      fingerprint,
      fence: randomUUID(),
      bindings: grant,
      holdMicros,
      deadlineAtMs: Math.min(grant.expiresAtMs, approved.expiresAtMs, now + policy.timeoutMs),
    });

    let identifiers: Readonly<{ requestId?: string; responseId: string }> | undefined;
    let structuredOutput = false;
    let usage: ProbeOutcome['usage'] = unknownUsage;
    const frame = Object.freeze({
      endpoint: grant.destination,
      project: grant.project,
      model: grant.model,
      body: serializeOpenAiResponsesBody(approved.input, policy.maxOutputTokens),
      digest: grant.envelopeSha256,
      authorization: `Bearer ${apiKey}`,
    });
    const egress = createProbeEgress(transport, grant.project, grant.envelopeSha256);
    const adapter = createOpenAiResponsesAdapter(
      {
        apiKey,
        approvedInput: approved.input,
        approvedEnvelopeSha256: grant.envelopeSha256,
        maxInputTokens: policy.maxInputTokens,
        maxOutputTokens: policy.maxOutputTokens,
        maxRequestBytes: maxEnvelopeBytes,
        maxResponseBytes: policy.maxResponseBytes,
        recordIdentifiers: (value) => {
          identifiers = value;
          return undefined;
        },
      },
      egress.http,
    );
    if (adapter.model !== grant.model) return denied;

    const snapshot: PolicySnapshot = Object.freeze({
      minimumRevision: grant.policyRevision,
      policy,
    });
    const coordinator = createOperatorOutboundCoordinator({
      now: Date.now,
      adapters: [
        Object.freeze({
          provider: adapter.provider,
          model: adapter.model,
          submit: async (request: Parameters<typeof adapter.submit>[0]) => {
            const response = await adapter.submit(request);
            if (response.status === 'completed') {
              structuredOutput = true;
              usage = response.usage;
            }
            return response;
          },
        }),
      ],
      ledger: {
        async reserve(reservation, reservationSignal) {
          if (
            reservationSignal.aborted ||
            reservation.operatorId !== grant.operatorId ||
            reservation.operationId !== claim.operationId ||
            reservation.costMicros !== holdMicros
          )
            return false;
          claimed = await ledger.reserve(claim);
          return claimed;
        },
      },
      authority: {
        verify: (token) =>
          token === signature && verifyOperatorGrant(token, grant, issuer, operatorId, Date.now())
            ? {
                operatorId,
                operationId: grant.operationId,
                question,
                deadlineAtMs: claim.deadlineAtMs,
              }
            : undefined,
        read: async () => ((await ledger.isActive(claim)) ? snapshot : undefined),
        async atSubmission(fenceSignal, start) {
          if (transport.prepare) {
            const current = authorizeGuidance(question, Date.now());
            if (
              fenceSignal.aborted ||
              !verifyOperatorGrant(signature, grant, issuer, operatorId, Date.now()) ||
              current?.binding.contentSha256 !== grant.contentSha256 ||
              !(await ledger.isActive(claim)) ||
              fenceSignal.aborted
            )
              return;
            closeTransport = () => transport.close?.();
            await transport.prepare(frame, fenceSignal);
          }
          await ledger.atSubmission(claim, fenceSignal, () => {
            if (verifyOperatorGrant(signature, grant, issuer, operatorId, Date.now())) {
              egress.withinFence(() => start(snapshot, transport.emergencyStop));
            }
          });
        },
      },
    });

    const result = await coordinator.execute(signature, signal);
    closeTransport?.();
    closeTransport = undefined;
    if (!claimed) return denied;
    const { initiated, upstreamResponse, requestId } = egress.evidence();
    const exactAnswer = result.status === 'completed';
    const evidence: ProbeOutcome = Object.freeze({
      submission: exactAnswer
        ? 'RESPONSE_RECEIVED'
        : initiated || result.submissionState === 'UNKNOWN'
          ? 'UNKNOWN'
          : 'NOT_SUBMITTED',
      providerResponse: upstreamResponse,
      structuredOutput,
      exactAnswer,
      usage,
      cost: 'unknown',
      ...(result.status === 'denied' ? { code: result.code } : {}),
      ...(requestId ? { requestId } : {}),
      ...identifiers,
    });
    return (await ledger.recordOutcome(claim, evidence))
      ? { status: 'recorded', evidence }
      : { status: 'audit_unavailable' };
  } catch {
    return claimed ? { status: 'audit_unavailable' } : denied;
  } finally {
    closeTransport?.();
  }
}
