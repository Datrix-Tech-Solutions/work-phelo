import { recordDevRequestTiming } from '../common/dev-request-timing';
import { BeforeApplicationShutdown, ConsoleLogger, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { Readable } from 'node:stream';
import { checkDevEgress } from '../config/dev-egress-gate';
import { DEV_LIVE_PROJECT, DevLivePilotPolicy, isDevPilotPrincipal } from '../config/runtime-env';
import type { ConversationGrant } from '../security/conversation-authorization.service';
import {
  DEV_LIVE_MAX_OUTPUT_TOKENS,
  followUpTopic,
  listDevLiveGuidance,
  resolveDevLiveGuidance,
} from './dev-live-guidance';
import {
  createOpenAiResponsesAdapter,
  OPENAI_RESPONSES_ENDPOINT,
  OPENAI_RESPONSES_MODEL,
} from './openai-responses.adapter';
import {
  createDevLiveOutboundCoordinator,
  DEV_LIVE_OUTBOUND_CAP_MS,
  ExecutionPolicy,
} from './outbound-execution';

export const DEV_LIVE_HTTP = Symbol('DEV_LIVE_HTTP');
const outputTokens = DEV_LIVE_MAX_OUTPUT_TOKENS;
const inputTokens = 2048;
export const DEV_LIVE_HOLD_MICROS = inputTokens + DEV_LIVE_MAX_OUTPUT_TOKENS;
const maxRequestBytes = 2048;
const maxResponseBytes = 16_384;
const persistenceWindowMs = 4000;
const timingLogger = new ConsoleLogger('AiLiveInference');

// One direct HTTPS request on a new TLS connection, with no redirect handler or retry.
export const requestDevLiveResponses: typeof fetch = async (url, options) => {
  const headers = new Headers(options?.headers);
  const authorization = headers.get('authorization');
  const signal = options?.signal;
  if (
    url !== OPENAI_RESPONSES_ENDPOINT ||
    options?.method !== 'POST' ||
    options.redirect !== 'error' ||
    !signal ||
    signal.aborted ||
    typeof options.body !== 'string' ||
    Buffer.byteLength(options.body) > maxRequestBytes ||
    !authorization ||
    !/^Bearer [!-~]{1,512}$/.test(authorization) ||
    headers.get('content-type') !== 'application/json' ||
    [...headers].length !== 2
  )
    throw new Error('Pilot transport denied');
  if (!(await checkDevEgress()) || signal.aborted) throw new Error('DEV egress unavailable');
  const body = options.body;
  return new Promise((resolve, reject) => {
    const unavailable = () => reject(new Error('Pilot transport unavailable'));
    const outgoing = request(
      OPENAI_RESPONSES_ENDPOINT,
      {
        method: 'POST',
        agent: false,
        family: 4,

        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
        signal,
        maxHeaderSize: 8192,
        headers: {
          Authorization: authorization,
          'OpenAI-Project': DEV_LIVE_PROJECT,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Connection: 'close',
        },
      },
      (incoming) => {
        try {
          const status = incoming.statusCode ?? 500;
          const resultHeaders = new Headers();
          for (const name of ['content-type', 'content-length', 'x-request-id']) {
            const value = incoming.headers[name];
            if (typeof value === 'string') resultHeaders.set(name, value);
          }
          const noBody = [204, 205, 304].includes(status);
          if (noBody) incoming.resume();
          resolve(
            new Response(noBody ? null : (Readable.toWeb(incoming) as ReadableStream), {
              status,
              headers: resultHeaders,
            }),
          );
        } catch {
          incoming.destroy();
          unavailable();
        }
      },
    );
    outgoing.once('upgrade', (_response, socket) => {
      socket.destroy();
      unavailable();
    });
    outgoing.once('error', unavailable);
    outgoing.end(body);
  });
};

export function matchesDevPilotEnvelope(policy: DevLivePilotPolicy, question: string): boolean {
  const guidance = resolveDevLiveGuidance(question);
  if (!guidance) return false;
  const matches = (entryId: string, envelopeSha256: string) =>
    policy.entries.some(
      (entry) => entry.entryId === entryId && entry.envelopeSha256 === envelopeSha256,
    );
  if (!matches(guidance.binding.entryId, guidance.envelopeSha256)) return false;
  const root = followUpTopic(guidance.binding.entryId);
  if (!root) return true;
  const parent = listDevLiveGuidance().find(({ binding }) => binding.entryId === root);
  return !!parent && matches(root, parent.envelopeSha256);
}

type Attempt = {
  grant: ConversationGrant<'append'>;
  tenantId: string;
  ownerUserId: string;
  operationId: string;
  question: string;
  deadlineAtMs: number;
  recheck: () => void;
  reserve: (
    revision: number,
    costMicros: number,
    budgetMicros: number,
    until: number,
  ) => Promise<boolean>;
  atSubmission: (revision: number, start: () => void) => Promise<void>;
};

@Injectable()
export class DevLivePilotService implements BeforeApplicationShutdown {
  private readonly revoked = new AbortController();
  constructor(
    private readonly config: ConfigService,
    @Inject(DEV_LIVE_HTTP) private readonly http: typeof fetch,
  ) {}

  beforeApplicationShutdown(): void {
    this.revoked.abort();
  }

  async generate(attempt: Attempt) {
    const current = () => {
      const policy = this.config.get<DevLivePilotPolicy>('AI_DEV_LIVE_PILOT_POLICY');
      if (
        this.revoked.signal.aborted ||
        this.config.get<boolean>('AI_DEV_LIVE_PILOT_ENABLED') !== true ||
        !isDevPilotPrincipal(policy, attempt.tenantId, attempt.ownerUserId)
      )
        return undefined;
      attempt.recheck();
      return policy;
    };
    const pilot = current();
    const guidance = resolveDevLiveGuidance(attempt.question);
    const entry =
      guidance && pilot?.entries.find(({ entryId }) => entryId === guidance.binding.entryId);
    if (!pilot || !guidance || !entry || !matchesDevPilotEnvelope(pilot, attempt.question))
      return { status: 'denied', code: 'UNAVAILABLE', submissionState: 'NOT_SUBMITTED' } as const;
    const outboundDeadlineAtMs = attempt.deadlineAtMs - persistenceWindowMs;
    const started = performance.now();
    const traceId = randomUUID();
    let transportStarted = false;
    const observe = (
      stage: string,
      details: { status?: number; outcome?: string; code?: string } = {},
    ) => {
      try {
        timingLogger.log(
          JSON.stringify({
            stage,
            traceId,
            elapsedMs: Math.round(performance.now() - started),
            ...details,
          }),
        );
      } catch {
        // Timing telemetry must never change the execution result.
      }
    };
    const apiKey = this.config.getOrThrow<string>('AI_DEV_OPENAI_API_KEY');
    const ids: { providerResponseId?: string; providerRequestId?: string } = {};
    const adapter = createOpenAiResponsesAdapter(
      {
        apiKey,
        devLiveCompose: true,
        approvedInput: guidance.input,
        approvedEnvelopeSha256: entry.envelopeSha256,
        maxInputTokens: inputTokens,
        maxOutputTokens: outputTokens,
        maxRequestBytes,
        maxResponseBytes,
        recordIdentifiers: ({ responseId, requestId }) => {
          if (!responseId.includes(apiKey)) ids.providerResponseId = responseId;
          if (requestId && !requestId.includes(apiKey)) ids.providerRequestId = requestId;
          return undefined;
        },
      },
      async (url, options) => {
        transportStarted = true;
        recordDevRequestTiming('provider_dispatch_started');
        observe('provider_submission_started');
        const response = await this.http(url, options);
        recordDevRequestTiming('provider_headers_received', undefined, response.status);
        observe('provider_headers_received', { status: response.status });
        return response;
      },
    );
    const policy: ExecutionPolicy = Object.freeze({
      ...guidance.binding,
      enabled: true,
      revision: pilot.revision,
      validFromMs: pilot.mode === 'persistent' ? 1 : pilot.validFromMs,
      expiresAtMs: pilot.mode === 'persistent' ? outboundDeadlineAtMs : pilot.expiresAtMs,
      provider: adapter.provider,
      model: OPENAI_RESPONSES_MODEL,
      pricingRevision: 'dev-luna-std-conservative-v1',
      currency: 'USD',
      timeoutMs: DEV_LIVE_OUTBOUND_CAP_MS,
      maxInputBytes: maxRequestBytes,
      maxResponseBytes,
      maxInputTokens: inputTokens,
      maxOutputTokens: outputTokens,
      // Round both approved Standard rates up to a whole microdollar per token.
      // Keep the entire hold until external billing reconciliation.
      inputCostMicrosPerToken: 1,
      outputCostMicrosPerToken: 1,
      maxCostMicros: pilot.budgetMicros,
    });
    const snapshot = () =>
      current() === pilot ? { minimumRevision: pilot.revision, policy } : undefined;
    const coordinator = createDevLiveOutboundCoordinator({
      now: Date.now,
      adapters: [adapter],
      authority: {
        verifyAppend: (grant) =>
          grant === attempt.grant && current()
            ? {
                tenantId: attempt.tenantId,
                ownerUserId: attempt.ownerUserId,
                operationId: attempt.operationId,
                question: attempt.question,
                deadlineAtMs: outboundDeadlineAtMs,
              }
            : undefined,
        read: () => Promise.resolve(snapshot()),
        atSubmission: async (signal, start) => {
          await attempt.atSubmission(pilot.revision, () => {
            if (!signal.aborted) {
              recordDevRequestTiming('ai_final_authorization_complete');
              start(snapshot(), this.revoked.signal);
            }
          });
        },
      },
      ledger: {
        reserve: async (hold, signal) => {
          if (signal.aborted) return false;
          const reserved = await attempt.reserve(
            hold.policyRevision,
            hold.costMicros,
            pilot.budgetMicros,
            attempt.deadlineAtMs,
          );
          if (reserved) {
            recordDevRequestTiming('ai_claim_committed');
            observe('ai_claim_committed');
          }
          return reserved;
        },
      },
    });
    const result = await coordinator.execute(attempt.grant, new AbortController().signal);
    if (transportStarted) {
      observe(
        'provider_attempt_finished',
        result.status === 'completed'
          ? { outcome: result.status }
          : { outcome: result.submissionState, code: result.code },
      );
    }
    return result.status === 'completed' ? { ...result, ids } : result;
  }
}
