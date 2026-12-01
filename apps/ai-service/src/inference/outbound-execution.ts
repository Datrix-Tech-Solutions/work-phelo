import type { ConversationGrant } from '../security/conversation-authorization.service';
import { authorizeGuidance, type AuthorizedGuidance } from './approved-guidance-input';
import type { ProviderErrorCode, SubmissionState } from './provider-error';

type Binding = AuthorizedGuidance['binding'];
type GuidanceInput = AuthorizedGuidance['input'];

interface VerifiedAppend {
  readonly tenantId: string;
  readonly ownerUserId: string;
  readonly operationId: string;
  readonly question: string;
  readonly deadlineAtMs: number;
}

interface ExecutionPolicy extends Binding {
  readonly enabled: boolean;
  readonly revision: number;
  readonly validFromMs: number;
  readonly expiresAtMs: number;
  readonly provider: string;
  readonly model: string;
  readonly pricingRevision: string;
  readonly timeoutMs: number;
  readonly maxInputBytes: number;
  readonly maxResponseBytes: number;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  readonly inputCostMicrosPerToken: number;
  readonly outputCostMicrosPerToken: number;
  readonly maxCostMicros: number;
}

interface PolicySnapshot {
  readonly minimumRevision: number;
  readonly policy: Readonly<ExecutionPolicy> | undefined;
}

interface ExecutionAuthority {
  // A future implementation must verify the append, receipt miss, and stable logical operation.
  verifyAppend(grant: ConversationGrant<'append'>): Readonly<VerifiedAppend> | undefined;
  read(signal: AbortSignal): Promise<PolicySnapshot | undefined>;
  // Invoke start synchronously within the authoritative submission fence. The callback must
  // not be retained. Revocation and inhibition share the same ordering as this fence.
  atSubmission(
    signal: AbortSignal,
    start: (snapshot: PolicySnapshot | undefined, revoked: AbortSignal) => void,
  ): Promise<void>;
}

interface Reservation {
  readonly tenantId: string;
  readonly ownerUserId: string;
  readonly operationId: string;
  readonly policyRevision: number;
  readonly provider: string;
  readonly model: string;
  readonly pricingRevision: string;
  readonly binding: Binding;
  readonly requests: 1;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costMicros: number;
}

interface OutboundDependencies {
  readonly authority: ExecutionAuthority;
  readonly ledger: {
    // True means an atomic, durably acknowledged operation claim, budget and concurrency hold.
    reserve(reservation: Readonly<Reservation>, signal: AbortSignal): Promise<boolean>;
  };
  readonly transport: {
    readonly provider: string;
    readonly model: string;
    // Only the coordinator invokes this seam. The guidance input is the entire content payload.
    submit(input: GuidanceInput, maxOutputTokens: number, signal: AbortSignal): Promise<unknown>;
  };
  readonly now: () => number;
}

type Result =
  | Readonly<{ status: 'completed'; answer: string }>
  | Readonly<{ status: 'denied'; code: ProviderErrorCode; submissionState: SubmissionState }>;

const maxDurationMs = 10_000;
const positiveInt = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const identifier = (value: string): boolean =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

function policyFor(snapshot: PolicySnapshot | undefined, binding: Binding, now: number) {
  const policy = snapshot?.policy;
  if (
    !policy ||
    policy.enabled !== true ||
    !positiveInt(snapshot?.minimumRevision ?? 0) ||
    !positiveInt(policy.revision) ||
    policy.revision !== snapshot?.minimumRevision ||
    !Number.isSafeInteger(now) ||
    !positiveInt(policy.validFromMs) ||
    !positiveInt(policy.expiresAtMs) ||
    !(policy.validFromMs <= now && now < policy.expiresAtMs) ||
    policy.catalogVersion !== binding.catalogVersion ||
    policy.entryId !== binding.entryId ||
    policy.purpose !== binding.purpose ||
    policy.contentSha256 !== binding.contentSha256 ||
    ![policy.provider, policy.model, policy.pricingRevision].every(identifier) ||
    ![
      policy.timeoutMs,
      policy.maxInputBytes,
      policy.maxResponseBytes,
      policy.maxInputTokens,
      policy.maxOutputTokens,
      policy.inputCostMicrosPerToken,
      policy.outputCostMicrosPerToken,
      policy.maxCostMicros,
    ].every(positiveInt) ||
    policy.timeoutMs > maxDurationMs
  )
    return undefined;

  const costMicros =
    policy.maxInputTokens * policy.inputCostMicrosPerToken +
    policy.maxOutputTokens * policy.outputCostMicrosPerToken;
  if (!positiveInt(costMicros) || costMicros > policy.maxCostMicros) return undefined;

  return {
    costMicros,
    revision: policy.revision,
    provider: policy.provider,
    model: policy.model,
    pricingRevision: policy.pricingRevision,
    validFromMs: policy.validFromMs,
    expiresAtMs: policy.expiresAtMs,
    timeoutMs: policy.timeoutMs,
    maxInputBytes: policy.maxInputBytes,
    maxResponseBytes: policy.maxResponseBytes,
    maxInputTokens: policy.maxInputTokens,
    maxOutputTokens: policy.maxOutputTokens,
    inputCostMicrosPerToken: policy.inputCostMicrosPerToken,
    outputCostMicrosPerToken: policy.outputCostMicrosPerToken,
    maxCostMicros: policy.maxCostMicros,
  };
}

async function bounded<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  let abort: () => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new Error('Outbound execution interrupted'));
    signal.addEventListener('abort', abort, { once: true });
  });
  const work = Promise.resolve().then(() => {
    if (signal.aborted) throw new Error('Outbound execution interrupted');
    return run();
  });
  try {
    return await Promise.race([cancelled, work]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

const denied = (code: ProviderErrorCode, started = false): Result => ({
  status: 'denied',
  code,
  submissionState: started ? 'UNKNOWN' : 'NOT_SUBMITTED',
});

type TransportResult = { ok: true; body: unknown } | { ok: false };
type Submission = {
  dispatchedAt: number;
  signal: AbortSignal;
  response: Promise<TransportResult>;
};

/** Unwired. There is no production authority, ledger, or transport implementation. */
export function createOutboundCoordinator(dependencies?: OutboundDependencies) {
  return {
    async execute(grant: ConversationGrant<'append'>, callerSignal: AbortSignal): Promise<Result> {
      if (callerSignal.aborted) return denied('CANCELLED');
      if (!dependencies) return denied('UNAVAILABLE');

      const { authority, ledger, transport, now } = dependencies;
      let started = false;
      let deadline = 0;
      let revoked: AbortSignal | undefined;
      let initialTimeout: AbortSignal | undefined;
      let executionTimeout: AbortSignal | undefined;
      let stopTransport: (() => void) | undefined;
      const interruption = (): ProviderErrorCode => {
        if (callerSignal.aborted || revoked?.aborted) return 'CANCELLED';
        if (initialTimeout?.aborted || executionTimeout?.aborted) return 'DEADLINE_EXCEEDED';
        try {
          if (deadline && now() >= deadline) return 'DEADLINE_EXCEEDED';
        } catch {
          // Keep clock failures behind the sanitized boundary.
        }
        return 'UNAVAILABLE';
      };
      try {
        const verified = authority.verifyAppend(grant);
        const start = now();
        if (
          !verified ||
          ![verified.tenantId, verified.ownerUserId, verified.operationId].every(identifier) ||
          !positiveInt(start) ||
          !positiveInt(verified.deadlineAtMs)
        )
          return denied('UNAVAILABLE');

        const { tenantId, ownerUserId, operationId, question, deadlineAtMs } = verified;
        if (deadlineAtMs <= start) return denied('DEADLINE_EXCEEDED');
        const guidance = authorizeGuidance(question, start);
        if (!guidance) return denied('UNAVAILABLE');
        deadline = Math.min(deadlineAtMs, guidance.expiresAtMs, start + maxDurationMs);
        initialTimeout = AbortSignal.timeout(deadline - start);
        const initial = AbortSignal.any([callerSignal, initialTimeout]);
        const snapshot = await bounded(initial, () => authority.read(initial));
        const checkedAt = now();
        const policy = policyFor(snapshot, guidance.binding, checkedAt);
        if (!policy || policy.provider !== transport.provider || policy.model !== transport.model) {
          return denied(interruption());
        }
        deadline = Math.min(deadline, start + policy.timeoutMs, policy.expiresAtMs);
        const expected = JSON.stringify({ answer: guidance.input.answer });
        if (
          Buffer.byteLength(JSON.stringify(guidance.input), 'utf8') > policy.maxInputBytes ||
          Buffer.byteLength(expected, 'utf8') > policy.maxResponseBytes
        )
          return denied('UNAVAILABLE');
        if (checkedAt < start || checkedAt >= deadline || initial.aborted)
          return denied(interruption());

        executionTimeout = AbortSignal.timeout(deadline - checkedAt);
        const signal = AbortSignal.any([initial, executionTimeout]);
        const reserved = await bounded(signal, () =>
          ledger.reserve(
            Object.freeze({
              tenantId,
              ownerUserId,
              operationId,
              policyRevision: policy.revision,
              provider: policy.provider,
              model: policy.model,
              pricingRevision: policy.pricingRevision,
              binding: guidance.binding,
              requests: 1 as const,
              inputTokens: policy.maxInputTokens,
              outputTokens: policy.maxOutputTokens,
              costMicros: policy.costMicros,
            }),
            signal,
          ),
        );
        if (reserved !== true || signal.aborted || now() >= deadline) return denied(interruption());

        // Keep the ledger claim and full hold even on an uncertain acknowledgement, abort or
        // invalid response. This coordinator has no reconciliation or release authority.
        const submission: { current?: Submission } = {};
        let accepting = true;
        try {
          await bounded(signal, () =>
            authority.atSubmission(signal, (current, revocation) => {
              if (!accepting || started || signal.aborted || revocation.aborted) return;
              const dispatchTime = now();
              if (dispatchTime < checkedAt || dispatchTime >= deadline) return;
              const fresh = authorizeGuidance(question, dispatchTime);
              const livePolicy = fresh && policyFor(current, fresh.binding, dispatchTime);
              if (
                !fresh ||
                !livePolicy ||
                fresh.expiresAtMs !== guidance.expiresAtMs ||
                fresh.binding.contentSha256 !== guidance.binding.contentSha256 ||
                JSON.stringify(livePolicy) !== JSON.stringify(policy)
              )
                return;

              const dispatchAt = now();
              if (
                !positiveInt(dispatchAt) ||
                dispatchAt < dispatchTime ||
                dispatchAt >= deadline ||
                signal.aborted ||
                revocation.aborted
              )
                return;

              revoked = revocation;
              const outbound = AbortSignal.any([signal, revocation]);
              const controller = new AbortController();
              const abortTransport = () => controller.abort();
              outbound.addEventListener('abort', abortTransport, { once: true });
              stopTransport = () => {
                outbound.removeEventListener('abort', abortTransport);
                controller.abort();
              };

              started = true;
              const response = transport
                .submit(fresh.input, policy.maxOutputTokens, controller.signal)
                .then(
                  (body): TransportResult => ({ ok: true, body }),
                  (): TransportResult => ({ ok: false }),
                );
              submission.current = { dispatchedAt: dispatchAt, signal: outbound, response };
            }),
          );
        } finally {
          accepting = false;
        }

        const dispatched = submission.current;
        if (!dispatched) return denied(interruption(), started);
        const result = await bounded(dispatched.signal, () => dispatched.response);
        const finishedAt = now();
        if (
          !positiveInt(finishedAt) ||
          finishedAt < dispatched.dispatchedAt ||
          dispatched.signal.aborted ||
          finishedAt >= deadline
        )
          return denied(interruption(), started);
        if (!result.ok) return denied('UNAVAILABLE', started);
        // Canonical, single-field JSON only. Equality rejects duplicate keys, extra output and
        // every answer other than the approved plain text. Return the catalog value.
        if (
          typeof result.body !== 'string' ||
          Buffer.byteLength(result.body, 'utf8') > policy.maxResponseBytes ||
          result.body !== expected
        )
          return denied('INVALID_RESPONSE', started);
        return { status: 'completed', answer: guidance.input.answer };
      } catch {
        return denied(interruption(), started);
      } finally {
        stopTransport?.();
      }
    },
  };
}
