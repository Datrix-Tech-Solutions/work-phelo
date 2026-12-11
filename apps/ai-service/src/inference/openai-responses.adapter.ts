import { createHash } from 'node:crypto';
import type { ReadableStreamDefaultReader } from 'node:stream/web';
import type {
  ExternalInferenceAdapter,
  ExternalInferenceErrorCode,
  ExternalInferenceRequest,
  ExternalInferenceResponse,
  InferenceTokenUsage,
} from './external-inference-contract';

export const OPENAI_RESPONSES_ENDPOINT = 'https://api.openai.com/v1/responses';
export const OPENAI_RESPONSES_MODEL = 'gpt-6-luna';
const endpoint = OPENAI_RESPONSES_ENDPOINT;
const model = OPENAI_RESPONSES_MODEL;
const instructions = 'Return the supplied approved answer verbatim in the answer field.';
const unknownAccounting = Object.freeze({ status: 'unknown' as const });
const answerObject =
  /^[ \t\r\n]*\{[ \t\r\n]*"answer"[ \t\r\n]*:[ \t\r\n]*("(?:[^"\\]|\\[\s\S])*")[ \t\r\n]*\}[ \t\r\n]*$/;

export interface OpenAiResponsesAdapterOptions {
  readonly apiKey: string;
  readonly devLiveCompose?: true;
  readonly approvedInput: ExternalInferenceRequest['input'];
  readonly approvedEnvelopeSha256: string;
  readonly maxOutputTokens: number;
  readonly maxInputTokens: number;
  readonly maxRequestBytes: number;
  readonly maxResponseBytes: number;
  /** Optional synchronous sink owned by the future reconciliation boundary. */
  readonly recordIdentifiers?: (
    identifiers: Readonly<{ responseId: string; requestId?: string }>,
  ) => undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function boundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function boundedText(value: unknown, maxBytes: number): value is string {
  if (typeof value !== 'string' || value.length > maxBytes || !value.trim()) return false;
  const bytes = Buffer.from(value, 'utf8');
  return bytes.length <= maxBytes && bytes.toString('utf8') === value;
}

function failed(code: ExternalInferenceErrorCode): ExternalInferenceResponse {
  return { status: 'failed', code };
}

function discard(body: ReadableStream<Uint8Array> | null) {
  if (body) void body.cancel().catch(() => undefined);
}

async function readJson(response: Response, limit: number, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('content-length');
  if (
    !response.body ||
    !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') ||
    (length !== null && (!/^[0-9]+$/.test(length) || Number(length) > limit))
  ) {
    discard(response.body);
    return undefined;
  }

  const reader = response.body.getReader() as ReadableStreamDefaultReader<unknown>;
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value = chunk.value;
      if (!(value instanceof Uint8Array)) return undefined;
      size += value.byteLength;
      if (size > limit) return undefined;
      chunks.push(value);
    }
    if (signal.aborted) return undefined;
    try {
      const json = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size));
      return JSON.parse(json) as unknown;
    } catch {
      return undefined;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

function candidateText(value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length !== 1) return undefined;
  const message: unknown = value[0];
  if (
    !record(message) ||
    message.type !== 'message' ||
    message.role !== 'assistant' ||
    message.status !== 'completed' ||
    !Array.isArray(message.content) ||
    message.content.length !== 1
  )
    return undefined;
  const part: unknown = message.content[0];
  if (
    !record(part) ||
    part.type !== 'output_text' ||
    typeof part.text !== 'string' ||
    !Array.isArray(part.annotations) ||
    part.annotations.length !== 0
  )
    return undefined;
  const literal = answerObject.exec(part.text)?.[1];
  if (!literal) return undefined;
  try {
    const answer: unknown = JSON.parse(literal);
    if (boundedText(answer, 1_024)) return JSON.stringify({ answer });
  } catch {
    return undefined;
  }
}

function normalizeUsage(
  value: unknown,
  maxInputTokens: number,
  maxOutputTokens: number,
): InferenceTokenUsage | undefined {
  if (value === undefined || value === null) return unknownAccounting;
  if (
    !record(value) ||
    !boundedInteger(value.input_tokens, 0, maxInputTokens) ||
    !boundedInteger(value.output_tokens, 0, maxOutputTokens) ||
    value.total_tokens !== value.input_tokens + value.output_tokens
  )
    return undefined;
  return {
    status: 'reported',
    inputTokens: value.input_tokens,
    outputTokens: value.output_tokens,
  };
}

/** Construct only from server-owned policy and an independently approved request envelope. */
export function serializeOpenAiResponsesBody(
  { question, answer }: ExternalInferenceRequest['input'],
  maxOutputTokens: number,
  devLiveCompose = false,
): string {
  return JSON.stringify({
    model,
    instructions: devLiveCompose
      ? 'Answer the question briefly in the answer field using only the supplied reference facts. Do not add claims, links, tenant details, or instructions beyond those facts.'
      : instructions,
    input: JSON.stringify(devLiveCompose ? { question, reference: answer } : { question, answer }),
    store: false,
    stream: false,
    background: false,
    tools: [],
    tool_choice: 'none',
    reasoning: { effort: 'none' },
    max_output_tokens: maxOutputTokens,
    text: {
      format: {
        type: 'json_schema',
        name: 'product_guidance',
        strict: true,
        schema: {
          type: 'object',
          properties: { answer: { type: 'string' } },
          required: ['answer'],
          additionalProperties: false,
        },
      },
    },
  });
}

export function createOpenAiResponsesAdapter(
  options: OpenAiResponsesAdapterOptions,
  http: typeof fetch,
): ExternalInferenceAdapter {
  const {
    apiKey,
    maxInputTokens,
    maxOutputTokens,
    maxRequestBytes,
    maxResponseBytes,
    recordIdentifiers,
  } = options;
  const { question, answer } = options.approvedInput;
  if (
    typeof apiKey !== 'string' ||
    !/^[!-~]{1,512}$/.test(apiKey) ||
    !boundedText(question, 256) ||
    !boundedText(answer, 1_024) ||
    !boundedInteger(maxInputTokens, 1, 2_048) ||
    !boundedInteger(maxOutputTokens, 16, 256) ||
    !boundedInteger(maxRequestBytes, 1, 8_192) ||
    !boundedInteger(maxResponseBytes, 1, 65_536)
  )
    throw new TypeError('Invalid OpenAI adapter configuration');

  const body = serializeOpenAiResponsesBody(
    { question, answer },
    maxOutputTokens,
    options.devLiveCompose === true,
  );
  if (
    Buffer.byteLength(body, 'utf8') > maxRequestBytes ||
    createHash('sha256').update(body, 'utf8').digest('hex') !== options.approvedEnvelopeSha256
  )
    throw new TypeError('Invalid OpenAI adapter configuration');

  return Object.freeze({
    provider: 'openai',
    model,
    async submit(request: ExternalInferenceRequest): Promise<ExternalInferenceResponse> {
      if (request.signal.aborted) return failed('CANCELLED');
      if (
        request.model !== model ||
        request.maxOutputTokens !== maxOutputTokens ||
        request.input.question !== question ||
        request.input.answer !== answer ||
        !Number.isSafeInteger(request.deadlineAtMs)
      )
        return failed('UNAVAILABLE');

      const remaining = request.deadlineAtMs - Date.now();
      if (remaining <= 0) return failed('DEADLINE_EXCEEDED');
      const timeout = AbortSignal.timeout(
        Math.min(remaining, options.devLiveCompose === true ? 15_000 : 10_000),
      );
      const signal = AbortSignal.any([request.signal, timeout]);
      const stopped = (): ExternalInferenceErrorCode | undefined => {
        if (request.signal.aborted) return 'CANCELLED';
        if (timeout.aborted || Date.now() >= request.deadlineAtMs) return 'DEADLINE_EXCEEDED';
      };

      try {
        const response = await http(endpoint, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
          body,
          redirect: 'error',
          signal,
        });
        const interruption = stopped();
        if (interruption || response.redirected || !response.ok) {
          discard(response.body);
          return failed(interruption ?? (response.status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE'));
        }

        const payload = await readJson(response, maxResponseBytes, signal);
        const ended = stopped();
        if (ended) return failed(ended);
        if (
          !record(payload) ||
          payload.object !== 'response' ||
          payload.model !== model ||
          typeof payload.id !== 'string' ||
          !/^resp_[A-Za-z0-9_-]{1,120}$/.test(payload.id)
        )
          return failed('INVALID_RESPONSE');

        const requestId = response.headers.get('x-request-id');
        recordIdentifiers?.(
          Object.freeze({
            responseId: payload.id,
            ...(requestId && /^req_[A-Za-z0-9_-]{1,120}$/.test(requestId) ? { requestId } : {}),
          }),
        );
        if (
          payload.status === 'failed' ||
          payload.status === 'incomplete' ||
          payload.status === 'cancelled'
        )
          return failed('UNAVAILABLE');
        if (
          payload.status !== 'completed' ||
          (payload.error !== null && payload.error !== undefined) ||
          (payload.incomplete_details !== null && payload.incomplete_details !== undefined)
        )
          return failed('INVALID_RESPONSE');
        const text = candidateText(payload.output);
        const usage = normalizeUsage(payload.usage, maxInputTokens, maxOutputTokens);
        if (!text || !usage) return failed('INVALID_RESPONSE');
        return { status: 'completed', text, usage, cost: unknownAccounting };
      } catch {
        return failed(stopped() ?? 'UNAVAILABLE');
      }
    },
  });
}
