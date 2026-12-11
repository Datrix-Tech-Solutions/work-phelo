import { isProxy } from 'node:util/types';
import type { ConversationGrant } from '../security/conversation-authorization.service';
import { authorizeGuidance, type AuthorizedGuidance } from './approved-guidance-input';
import { resolveDevLiveGuidance } from './dev-live-guidance';
import type {
  ExternalInferenceAdapter,
  ExternalInferenceErrorCode,
  ExternalInferenceFailure,
  ExternalInferenceResponse,
  InferenceReportedCost,
  InferenceTokenUsage,
} from './external-inference-contract';

type Binding = AuthorizedGuidance['binding'];
type ResolvedGuidance = Omit<AuthorizedGuidance, 'expiresAtMs'> & { expiresAtMs?: number };

interface VerifiedAppend {
  readonly tenantId: string;
  readonly ownerUserId: string;
  readonly operationId: string;
  readonly question: string;
  readonly deadlineAtMs: number;
}

export interface ExecutionPolicy extends Binding {
  readonly enabled: boolean;
  readonly revision: number;
  readonly validFromMs: number;
  readonly expiresAtMs: number;
  readonly provider: string;
  readonly model: string;
  readonly pricingRevision: string;
  readonly currency: string;
  readonly timeoutMs: number;
  readonly maxInputBytes: number;
  readonly maxResponseBytes: number;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  readonly inputCostMicrosPerToken: number;
  readonly outputCostMicrosPerToken: number;
  readonly maxCostMicros: number;
}

export interface PolicySnapshot {
  readonly minimumRevision: number;
  readonly policy: Readonly<ExecutionPolicy> | undefined;
}

interface VerifiedOperator {
  readonly operatorId: string;
  readonly operationId: string;
  readonly question: string;
  readonly deadlineAtMs: number;
}

interface SubmissionAuthority {
  read(signal: AbortSignal): Promise<PolicySnapshot | undefined>;
  // Invoke start synchronously within the authoritative submission fence. The callback must
  // not be retained. Revocation and inhibition share the same ordering as this fence.
  atSubmission(
    signal: AbortSignal,
    start: (snapshot: PolicySnapshot | undefined, revoked: AbortSignal) => void,
  ): Promise<void>;
}

interface Reservation {
  readonly operationId: string;
  readonly policyRevision: number;
  readonly provider: string;
  readonly model: string;
  readonly pricingRevision: string;
  readonly currency: string;
  readonly binding: Binding;
  readonly requests: 1;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costMicros: number;
}

type ConversationReservation = Reservation & Pick<VerifiedAppend, 'tenantId' | 'ownerUserId'>;
export type OperatorReservation = Reservation & Pick<VerifiedOperator, 'operatorId'>;

interface ExecutionDependencies<Grant, Principal extends Record<string, string>> {
  readonly authority: SubmissionAuthority & {
    verify(
      grant: Grant,
    ):
      | Readonly<Pick<VerifiedAppend, 'operationId' | 'question' | 'deadlineAtMs'> & Principal>
      | undefined;
  };
  readonly ledger: {
    // True means an atomic, durably acknowledged operation claim, budget and concurrency hold.
    reserve(reservation: Readonly<Reservation & Principal>, signal: AbortSignal): Promise<boolean>;
  };
  readonly adapters: readonly ExternalInferenceAdapter[];
  readonly now: () => number;
}

type OutboundDependencies = Omit<
  ExecutionDependencies<
    ConversationGrant<'append'>,
    Pick<ConversationReservation, 'tenantId' | 'ownerUserId'>
  >,
  'authority'
> & {
  readonly authority: SubmissionAuthority & {
    // Verify the append, receipt miss, and stable logical operation independently.
    verifyAppend(grant: ConversationGrant<'append'>): Readonly<VerifiedAppend> | undefined;
  };
};

export type OutboundResult =
  | Readonly<{
      status: 'completed';
      answer: string;
      usage: InferenceTokenUsage;
      cost: InferenceReportedCost;
    }>
  | ExternalInferenceFailure;

export const DEV_LIVE_OUTBOUND_CAP_MS = 19_000;
const currencies = new Set(Intl.supportedValuesOf('currency'));
const nonnegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const positiveInt = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const identifier = (value: string): boolean =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

function policyFor(
  snapshot: PolicySnapshot | undefined,
  binding: Binding,
  now: number,
  maxDurationMs: number,
) {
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
    !currencies.has(policy.currency) ||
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
    currency: policy.currency,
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

type ValidatedPolicy = NonNullable<ReturnType<typeof policyFor>>;

function selectAdapter(adapters: readonly ExternalInferenceAdapter[], policy: ValidatedPolicy) {
  const matches = adapters.filter(
    (adapter) => adapter.provider === policy.provider && adapter.model === policy.model,
  );
  if (matches.length === 1) return matches[0];
}

// Copy only data properties from plain records. Never forward adapter-owned objects.
function readRecord(value: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (
    !value ||
    typeof value !== 'object' ||
    isProxy(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return undefined;
  if (Reflect.ownKeys(value).length !== keys.length) return undefined;
  const record: Record<string, unknown> = {};
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property || !Object.hasOwn(property, 'value')) return undefined;
    record[key] = property.value;
  }
  return record;
}

const unknownAccounting = Object.freeze({ status: 'unknown' as const });

function readUsage(value: unknown, policy: ValidatedPolicy): InferenceTokenUsage | undefined {
  if (readRecord(value, ['status'])?.status === 'unknown') return unknownAccounting;
  const usage = readRecord(value, ['status', 'inputTokens', 'outputTokens']);
  if (
    usage?.status !== 'reported' ||
    !nonnegativeInt(usage.inputTokens) ||
    !nonnegativeInt(usage.outputTokens) ||
    usage.inputTokens > policy.maxInputTokens ||
    usage.outputTokens > policy.maxOutputTokens
  )
    return undefined;
  return Object.freeze({
    status: 'reported',
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  });
}

function readCost(value: unknown, policy: ValidatedPolicy): InferenceReportedCost | undefined {
  if (readRecord(value, ['status'])?.status === 'unknown') return unknownAccounting;
  const cost = readRecord(value, ['status', 'currency', 'amountMicros']);
  if (
    cost?.status !== 'reported' ||
    cost.currency !== policy.currency ||
    !nonnegativeInt(cost.amountMicros) ||
    cost.amountMicros > policy.costMicros
  )
    return undefined;
  return Object.freeze({
    status: 'reported',
    currency: policy.currency,
    amountMicros: cost.amountMicros,
  });
}

function readResponse(
  value: unknown,
  expected: string,
  policy: ValidatedPolicy,
  compose: boolean,
): ExternalInferenceResponse | undefined {
  const failure = readRecord(value, ['status', 'code']);
  if (failure?.status === 'failed') {
    const { code } = failure;
    switch (code) {
      case 'CANCELLED':
      case 'DEADLINE_EXCEEDED':
      case 'UNAVAILABLE':
      case 'INVALID_RESPONSE':
      case 'RATE_LIMITED':
        return { status: 'failed', code };
    }
  }
  const response = readRecord(value, ['status', 'text', 'usage', 'cost']);
  const text = response?.text;
  if (response?.status !== 'completed' || typeof text !== 'string') return undefined;
  if (compose) {
    if (Buffer.byteLength(text) > Math.min(policy.maxResponseBytes, 4096)) return undefined;
    try {
      const answer = readRecord(JSON.parse(text) as unknown, ['answer'])?.answer;
      if (
        typeof answer !== 'string' ||
        !answer.trim() ||
        Buffer.byteLength(answer) > 1024 ||
        Buffer.from(answer).toString('utf8') !== answer ||
        JSON.stringify({ answer }) !== text
      )
        return undefined;
    } catch {
      return undefined;
    }
  } else if (text !== expected) return undefined;
  const usage = readUsage(response.usage, policy);
  const cost = readCost(response.cost, policy);
  if (usage && cost) return { status: 'completed', text, usage, cost };
}

const denied = (code: ExternalInferenceErrorCode, started = false): ExternalInferenceFailure =>
  Object.freeze({
    status: 'denied',
    code,
    submissionState: started ? 'UNKNOWN' : 'NOT_SUBMITTED',
  });

type AdapterOutcome = { ok: true; value: unknown } | { ok: false };
type Submission = {
  dispatchedAt: number;
  signal: AbortSignal;
  response: Promise<AdapterOutcome>;
};

export function createOutboundCoordinator(dependencies?: OutboundDependencies) {
  return conversationCoordinator(dependencies, false);
}

/** The DEV pilot uses the code-reviewed allowlist. Other callers remain exact-answer only. */
export function createDevLiveOutboundCoordinator(dependencies: OutboundDependencies) {
  return conversationCoordinator(dependencies, true);
}

function conversationCoordinator(dependencies: OutboundDependencies | undefined, compose: boolean) {
  return createCoordinator(
    dependencies && {
      ...dependencies,
      authority: {
        read: (signal: AbortSignal) => dependencies.authority.read(signal),
        atSubmission: (signal, start) => dependencies.authority.atSubmission(signal, start),
        verify: (grant: ConversationGrant<'append'>) => dependencies.authority.verifyAppend(grant),
      },
    },
    ({ tenantId, ownerUserId }: VerifiedAppend) => ({ tenantId, ownerUserId }),
    compose,
  );
}

/** Separate operator authority. No conversation grant or tenant identity is accepted. */
export function createOperatorOutboundCoordinator(
  dependencies: ExecutionDependencies<string, Pick<VerifiedOperator, 'operatorId'>>,
) {
  return createCoordinator(dependencies, ({ operatorId }) => ({ operatorId }));
}

function createCoordinator<Grant, Principal extends Record<string, string>>(
  dependencies: ExecutionDependencies<Grant, Principal> | undefined,
  principalFor: (
    verified: Pick<VerifiedAppend, 'operationId' | 'question' | 'deadlineAtMs'> & Principal,
  ) => Principal,
  compose = false,
) {
  const maxDurationMs = compose ? DEV_LIVE_OUTBOUND_CAP_MS : 10_000;
  const resolve: (question: string, now: number) => ResolvedGuidance | undefined = compose
    ? resolveDevLiveGuidance
    : authorizeGuidance;
  return {
    async execute(grant: Grant, callerSignal: AbortSignal): Promise<OutboundResult> {
      if (callerSignal.aborted) return denied('CANCELLED');
      if (!dependencies) return denied('UNAVAILABLE');

      const { authority, ledger, now } = dependencies;
      let started = false;
      let deadline = 0;
      let revoked: AbortSignal | undefined;
      let initialTimeout: AbortSignal | undefined;
      let executionTimeout: AbortSignal | undefined;
      let stopAdapter: (() => void) | undefined;
      const interruption = (): ExternalInferenceErrorCode => {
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
        const verified = authority.verify(grant);
        const start = now();
        if (!verified) return denied('UNAVAILABLE');
        const principal = principalFor(verified);
        if (
          ![...Object.values<string>(principal), verified.operationId].every(identifier) ||
          !positiveInt(start) ||
          !positiveInt(verified.deadlineAtMs)
        )
          return denied('UNAVAILABLE');

        const { operationId, question, deadlineAtMs } = verified;
        if (deadlineAtMs <= start) return denied('DEADLINE_EXCEEDED');
        const guidance = resolve(question, start);
        if (!guidance) return denied('UNAVAILABLE');
        deadline = Math.min(
          deadlineAtMs,
          guidance.expiresAtMs ?? deadlineAtMs,
          start + maxDurationMs,
        );
        initialTimeout = AbortSignal.timeout(deadline - start);
        const initial = AbortSignal.any([callerSignal, initialTimeout]);
        const snapshot = await bounded(initial, () => authority.read(initial));
        const checkedAt = now();
        const policy = policyFor(snapshot, guidance.binding, checkedAt, maxDurationMs);
        if (!policy) return denied(interruption());
        const adapter = selectAdapter(dependencies.adapters, policy);
        if (!adapter) return denied(interruption());
        const submit = adapter.submit;
        if (typeof submit !== 'function') return denied(interruption());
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
              ...principal,
              operationId,
              policyRevision: policy.revision,
              provider: policy.provider,
              model: policy.model,
              pricingRevision: policy.pricingRevision,
              currency: policy.currency,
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
              const fresh = resolve(question, dispatchTime);
              const livePolicy =
                fresh && policyFor(current, fresh.binding, dispatchTime, maxDurationMs);
              if (
                !fresh ||
                !livePolicy ||
                fresh.expiresAtMs !== guidance.expiresAtMs ||
                fresh.binding.contentSha256 !== guidance.binding.contentSha256 ||
                JSON.stringify(livePolicy) !== JSON.stringify(policy) ||
                selectAdapter(dependencies.adapters, livePolicy) !== adapter ||
                adapter.submit !== submit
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
              const abortAdapter = () => controller.abort();
              outbound.addEventListener('abort', abortAdapter, { once: true });
              stopAdapter = () => {
                outbound.removeEventListener('abort', abortAdapter);
                controller.abort();
              };

              started = true;
              const response = Promise.resolve(
                submit.call(
                  adapter,
                  Object.freeze({
                    input: fresh.input,
                    model: policy.model,
                    maxOutputTokens: policy.maxOutputTokens,
                    deadlineAtMs: deadline,
                    signal: controller.signal,
                  }),
                ),
              ).then(
                (value): AdapterOutcome => ({ ok: true, value }),
                (): AdapterOutcome => ({ ok: false }),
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
        const response = readResponse(result.value, expected, policy, compose);
        if (!response) return denied('INVALID_RESPONSE', started);
        if (response.status === 'failed') return denied(response.code, started);
        return Object.freeze({
          status: 'completed',
          answer: compose
            ? (JSON.parse(response.text) as { answer: string }).answer
            : guidance.input.answer,
          usage: response.usage,
          cost: response.cost,
        });
      } catch {
        return denied(interruption(), started);
      } finally {
        stopAdapter?.();
      }
    },
  };
}
