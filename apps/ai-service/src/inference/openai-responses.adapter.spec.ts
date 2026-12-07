import type {
  ExternalInferenceErrorCode,
  ExternalInferenceRequest,
} from './external-inference-contract';
import {
  createOpenAiResponsesAdapter,
  serializeOpenAiResponsesBody,
  type OpenAiResponsesAdapterOptions,
} from './openai-responses.adapter';

const approvedInput = { question: 'Synthetic question?', answer: 'Synthetic approved answer.' };
const options: OpenAiResponsesAdapterOptions = {
  apiKey: 'synthetic-key-do-not-log',
  approvedInput,
  approvedEnvelopeSha256: '025b88b9f8669233154a3687147ac505a43f10a5f06f5002eb71bdc609fe4be3',
  maxOutputTokens: 256,
  maxInputTokens: 2_048,
  maxRequestBytes: 2_048,
  maxResponseBytes: 4_096,
};

const candidate = JSON.stringify({ answer: approvedInput.answer });
const unknown = { status: 'unknown' };
const usage = { input_tokens: 30, output_tokens: 12, total_tokens: 42 };

function request(overrides: Partial<ExternalInferenceRequest> = {}): ExternalInferenceRequest {
  return {
    input: approvedInput,
    model: 'gpt-6-luna',
    maxOutputTokens: options.maxOutputTokens,
    deadlineAtMs: Date.now() + 5_000,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function message(content: unknown[] = [{ type: 'output_text', text: candidate, annotations: [] }]) {
  return { type: 'message', role: 'assistant', status: 'completed', content };
}

function envelope(overrides: Record<string, unknown> = {}) {
  return {
    object: 'response',
    id: 'resp_fixture',
    model: 'gpt-6-luna',
    status: 'completed',
    error: null,
    incomplete_details: null,
    output: [message()],
    usage,
    ...overrides,
  };
}

function json(payload: unknown, headers: Record<string, string> = {}) {
  return Response.json(payload, { headers });
}

function transport() {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
}

function failure(code: ExternalInferenceErrorCode) {
  return { status: 'failed', code };
}

it('uses identical complete UTF-8 bytes for staging and adapter submission', async () => {
  const fixture = transport().mockResolvedValue(json(envelope()));
  await createOpenAiResponsesAdapter(options, fixture).submit(request());
  expect(fixture.mock.calls[0][1]?.body).toBe(
    serializeOpenAiResponsesBody(approvedInput, options.maxOutputTokens),
  );
});

describe('OpenAI Responses adapter with simulated HTTP', () => {
  it('sends exactly one fixed, tool-free foreground request to the pinned endpoint', async () => {
    const http = transport().mockResolvedValue(json(envelope(), { 'x-request-id': 'req_fixture' }));
    const recordIdentifiers = jest.fn(() => undefined);
    const adapter = createOpenAiResponsesAdapter({ ...options, recordIdentifiers }, http);
    expect(adapter).toMatchObject({ provider: 'openai', model: 'gpt-6-luna' });
    expect(await adapter.submit(request())).toEqual({
      status: 'completed',
      text: candidate,
      usage: { status: 'reported', inputTokens: 30, outputTokens: 12 },
      cost: unknown,
    });
    expect(http).toHaveBeenCalledTimes(1);
    const [url, init] = http.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init).toEqual({
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + options.apiKey,
        'Content-Type': 'application/json',
      },
      body: expect.any(String) as unknown,
      redirect: 'error',
      signal: expect.any(AbortSignal) as unknown,
    });
    if (typeof init?.body !== 'string') throw new Error('Expected a serialized request');
    const requestBody: unknown = JSON.parse(init.body);
    expect(requestBody).toEqual({
      model: 'gpt-6-luna',
      instructions: 'Return the supplied approved answer verbatim in the answer field.',
      input: JSON.stringify(approvedInput),
      store: false,
      stream: false,
      background: false,
      tools: [],
      tool_choice: 'none',
      reasoning: { effort: 'none' },
      max_output_tokens: 256,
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
    expect(recordIdentifiers).toHaveBeenCalledTimes(1);
    expect(recordIdentifiers).toHaveBeenCalledWith({
      responseId: 'resp_fixture',
      requestId: 'req_fixture',
    });
  });

  it('canonicalizes the single-field output while leaving answer authorization to the coordinator', async () => {
    const text = ' \n{ "answer" : "Different valid candidate." }\r\n';
    const http = transport().mockResolvedValue(
      json(envelope({ output: [message([{ type: 'output_text', text, annotations: [] }])] })),
    );
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toMatchObject({
      status: 'completed',
      text: '{"answer":"Different valid candidate."}',
    });
  });

  it.each([
    ['a different model', { model: 'unapproved-model' }],
    ['a different output budget', { maxOutputTokens: 32 }],
    ['a different question', { input: { ...approvedInput, question: 'Unapproved' } }],
    ['a different source answer', { input: { ...approvedInput, answer: 'Unapproved' } }],
    ['an invalid deadline', { deadlineAtMs: Infinity }],
  ])('rejects %s before sending', async (_label, overrides) => {
    const http = transport();
    expect(await createOpenAiResponsesAdapter(options, http).submit(request(overrides))).toEqual(
      failure('UNAVAILABLE'),
    );
    expect(http).not.toHaveBeenCalled();
  });

  it('rejects an oversized or unapproved envelope and redacts configuration errors', () => {
    const http = transport();
    expect(() => createOpenAiResponsesAdapter({ ...options, maxRequestBytes: 1 }, http)).toThrow(
      'Invalid OpenAI adapter configuration',
    );
    expect(() =>
      createOpenAiResponsesAdapter({ ...options, apiKey: 'secret\nheader' }, http),
    ).toThrow(/^Invalid OpenAI adapter configuration$/);
    expect(() =>
      createOpenAiResponsesAdapter({ ...options, approvedEnvelopeSha256: '0'.repeat(64) }, http),
    ).toThrow(/^Invalid OpenAI adapter configuration$/);
    expect(http).not.toHaveBeenCalled();
  });

  it.each([400, 401, 429, 500, 503, 307])(
    'sanitizes HTTP %i and never retries or follows it',
    async (status) => {
      const http = transport().mockResolvedValue(
        new Response(options.apiKey + approvedInput.answer, {
          status,
          headers: { Location: 'https://example.invalid' },
        }),
      );
      expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
        failure(status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE'),
      );
      expect(http).toHaveBeenCalledTimes(1);
      expect(http.mock.calls[0][1]?.redirect).toBe('error');
    },
  );

  it('sanitizes exceptions and makes one attempt on a network failure', async () => {
    const http = transport().mockRejectedValue(new Error(options.apiKey + approvedInput.answer));
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('UNAVAILABLE'),
    );
    expect(http).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['empty body', ''],
    ['malformed JSON', '{"object":'],
  ])('rejects %s', async (_label, body) => {
    const http = transport().mockResolvedValue(
      new Response(body, { headers: { 'Content-Type': 'application/json' } }),
    );
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('INVALID_RESPONSE'),
    );
  });

  it.each([
    ['a different model', { model: 'gpt-other' }],
    ['an unknown state', { status: 'unexpected' }],
    ['a contradictory completed state', { incomplete_details: { reason: 'max_output_tokens' } }],
    ['empty output', { output: [] }],
    ['refusal', { output: [message([{ type: 'refusal', refusal: 'private refusal' }])] }],
    ['tool output', { output: [message(), { type: 'function_call' }] }],
    ['a response in progress', { output: [{ ...message(), status: 'in_progress' }] }],
    ['missing annotations', { output: [message([{ type: 'output_text', text: candidate }])] }],
    ['untrusted identifier', { id: 'resp_bad id' }],
  ])('rejects %s with no raw payload in the result', async (_label, overrides) => {
    const http = transport().mockResolvedValue(json(envelope(overrides)));
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('INVALID_RESPONSE'),
    );
  });

  it.each(['failed', 'incomplete', 'cancelled'])(
    'rejects %s but retains safe reconciliation IDs',
    async (status) => {
      const http = transport().mockResolvedValue(
        json(envelope({ status }), { 'x-request-id': 'unsafe value' }),
      );
      const recordIdentifiers = jest.fn(() => undefined);
      const adapter = createOpenAiResponsesAdapter({ ...options, recordIdentifiers }, http);
      expect(await adapter.submit(request())).toEqual(failure('UNAVAILABLE'));
      expect(recordIdentifiers).toHaveBeenCalledWith({ responseId: 'resp_fixture' });
    },
  );

  it.each([
    '{"answer":"ok","extra":"data"}',
    '{"answer":"first","answer":"last"}',
    '{"answer":4}',
    '{"answer":" "}',
    '{"answer":"\\ud800"}',
    '["answer"]',
    '{"answer":"not closed}',
  ])('rejects an invalid structured answer %s', async (text) => {
    const http = transport().mockResolvedValue(
      json(envelope({ output: [message([{ type: 'output_text', text, annotations: [] }])] })),
    );
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('INVALID_RESPONSE'),
    );
  });

  it.each([null, undefined])('keeps absent usage and cost explicitly unknown', async (value) => {
    const http = transport().mockResolvedValue(json(envelope({ usage: value })));
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual({
      status: 'completed',
      text: candidate,
      usage: unknown,
      cost: unknown,
    });
  });

  it.each([
    {},
    { ...usage, input_tokens: -1 },
    { ...usage, input_tokens: 1.5 },
    { ...usage, input_tokens: 2_049, total_tokens: 2_061 },
    { ...usage, output_tokens: 257, total_tokens: 287 },
    { ...usage, total_tokens: Number.MAX_SAFE_INTEGER + 1 },
    { ...usage, output_tokens: '12' },
    { ...usage, total_tokens: 99 },
  ])('fails closed on invalid present usage %j', async (value) => {
    const http = transport().mockResolvedValue(json(envelope({ usage: value })));
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('INVALID_RESPONSE'),
    );
  });

  it('honors pre-abort and expired deadlines without invoking transport', async () => {
    const http = transport();
    const adapter = createOpenAiResponsesAdapter(options, http);
    expect(await adapter.submit(request({ signal: AbortSignal.abort() }))).toEqual(
      failure('CANCELLED'),
    );
    expect(await adapter.submit(request({ deadlineAtMs: Date.now() - 1 }))).toEqual(
      failure('DEADLINE_EXCEEDED'),
    );
    expect(http).not.toHaveBeenCalled();
  });

  it('aborts an in-flight request once on caller cancellation', async () => {
    const controller = new AbortController();
    const http = transport().mockImplementation((_url, init) => {
      expect(init?.signal?.aborted).toBe(false);
      controller.abort();
      return Promise.reject(new Error('private transport reason'));
    });
    expect(
      await createOpenAiResponsesAdapter(options, http).submit(
        request({ signal: controller.signal }),
      ),
    ).toEqual(failure('CANCELLED'));
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('times out while reading a response body and cancels the stream', async () => {
    const cancel = jest.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const http = transport().mockResolvedValue(
      new Response(body, { headers: { 'Content-Type': 'application/json' } }),
    );
    const keepAlive = setInterval(() => undefined, 100);
    try {
      const result = await createOpenAiResponsesAdapter(options, http).submit(
        request({ deadlineAtMs: Date.now() + 25 }),
      );
      expect(result).toEqual(failure('DEADLINE_EXCEEDED'));
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(http).toHaveBeenCalledTimes(1);
    } finally {
      clearInterval(keepAlive);
    }
  });

  it.each([true, false])(
    'rejects oversized streamed bodies with and without Content-Length (%s)',
    async (declareLength) => {
      const cancel = jest.fn();
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => controller.enqueue(new Uint8Array(options.maxResponseBytes + 1)),
        cancel,
      });
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (declareLength) headers.set('Content-Length', String(options.maxResponseBytes + 1));
      const http = transport().mockResolvedValue(new Response(body, { headers }));
      expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
        failure('INVALID_RESPONSE'),
      );
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(http).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects invalid UTF-8 instead of accepting replacement characters', async () => {
    const http = transport().mockResolvedValue(
      new Response(new Uint8Array([0xc3, 0x28]), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await createOpenAiResponsesAdapter(options, http).submit(request())).toEqual(
      failure('INVALID_RESPONSE'),
    );
  });
});
