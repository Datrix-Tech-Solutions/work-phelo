import type { ConversationGrant } from '../security/conversation-authorization.service';
import { buildApprovedGuidanceInput, authorizeGuidance } from './approved-guidance-input';
import { PRODUCT_GUIDANCE_CATALOG } from './demo-guidance';
import type {
  ExternalInferenceAdapter,
  ExternalInferenceResponse,
} from './external-inference-contract';
import { createOutboundCoordinator } from './outbound-execution';
import * as approvals from './product-guidance-approvals';

type Dependencies = NonNullable<Parameters<typeof createOutboundCoordinator>[0]>;
type Authority = Dependencies['authority'];
type Verify = Authority['verifyAppend'];
type Append = NonNullable<ReturnType<Verify>>;
type Snapshot = NonNullable<Awaited<ReturnType<Authority['read']>>>;
type Policy = NonNullable<Snapshot['policy']>;
type Reserve = Dependencies['ledger']['reserve'];
type Submit = ExternalInferenceAdapter['submit'];

const [entry] = PRODUCT_GUIDANCE_CATALOG.entries;
const [pending, ...others] = approvals.PRODUCT_GUIDANCE_APPROVALS;
const start = Date.parse('2030-06-15T12:00:00.000Z');
const approvedAt = '2030-06-01T12:00:00.000Z';
const expiry = '2030-07-01T12:00:00.000Z';
const evidence = {
  reviewerId: '12345678',
  decidedAt: approvedAt,
  evidenceUrl: 'https://github.com/Datrix-Tech-Solutions/work-phelo/pull/123#pullrequestreview-456',
  reviewedContentSha256: pending.contentSha256,
};

function approve(status: 'approved' | 'revoked' = 'approved', expiresAt = expiry) {
  const approved = { status: 'approved' as const, ...evidence, expiresAt };
  const revoked = {
    status: 'revoked' as const,
    ...evidence,
    decidedAt: '2030-06-02T12:00:00.000Z',
  };
  const decisions = [...pending.decisions, approved, ...(status === 'revoked' ? [revoked] : [])];
  jest.replaceProperty(approvals, 'PRODUCT_GUIDANCE_APPROVALS', [
    { ...pending, decisions },
    ...others,
  ]);
}

const notSubmitted = { status: 'denied', code: 'UNAVAILABLE', submissionState: 'NOT_SUBMITTED' };
const unknown = { status: 'denied', code: 'UNAVAILABLE', submissionState: 'UNKNOWN' };

const unknownAccounting = { status: 'unknown' } as const;
const completed = {
  status: 'completed',
  answer: entry.answer,
  usage: unknownAccounting,
  cost: unknownAccounting,
};
const adapterResult: ExternalInferenceResponse = {
  status: 'completed',
  text: JSON.stringify({ answer: entry.answer }),
  usage: unknownAccounting,
  cost: unknownAccounting,
};
const invalidResponse = { ...unknown, code: 'INVALID_RESPONSE' };

function setup() {
  const verified = new Map<ConversationGrant<'append'>, Append>();
  function grant(overrides: Partial<Append> = {}) {
    const capability = Object.freeze({}) as ConversationGrant<'append'>;
    verified.set(capability, {
      tenantId: 'tenant-canary',
      ownerUserId: 'owner-canary',
      operationId: 'operation-1',
      question: entry.question,
      deadlineAtMs: start + 5_000,
      ...overrides,
    });
    return capability;
  }

  const policy: Policy = {
    enabled: true,
    revision: 2,
    catalogVersion: pending.catalogVersion,
    entryId: pending.entryId,
    purpose: pending.purpose,
    contentSha256: pending.contentSha256,
    validFromMs: start - 1,
    expiresAtMs: start + 5_000,
    provider: 'isolated-fake',
    model: 'fixed-model',
    pricingRevision: 'price-1',
    currency: 'USD',
    timeoutMs: 2_000,
    maxInputBytes: 2_000,
    maxResponseBytes: 2_000,
    maxInputTokens: 200,
    maxOutputTokens: 100,
    inputCostMicrosPerToken: 1,
    outputCostMicrosPerToken: 2,
    maxCostMicros: 400,
  };
  const state: {
    now: number;
    snapshot: Snapshot | undefined;
    remainingMicros: number;
    remainingSlots: number;
  } = {
    now: start,
    snapshot: { minimumRevision: 2, policy },
    remainingMicros: 400,
    remainingSlots: 1,
  };
  const revocation = new AbortController();
  const client = new AbortController();
  const holds = new Set<string>();
  const read = jest.fn<ReturnType<Authority['read']>, Parameters<Authority['read']>>(() =>
    Promise.resolve(state.snapshot),
  );
  const atSubmission = jest.fn<
    ReturnType<Authority['atSubmission']>,
    Parameters<Authority['atSubmission']>
  >((_signal, dispatch) => {
    dispatch(state.snapshot, revocation.signal);
    return Promise.resolve();
  });
  // This Set only simulates the durable claim contract. It demonstrates no persistence or HA.
  const reserve = jest.fn<ReturnType<Reserve>, Parameters<Reserve>>((reservation) => {
    const key = JSON.stringify([
      reservation.tenantId,
      reservation.ownerUserId,
      reservation.operationId,
    ]);
    if (holds.has(key) || reservation.costMicros > state.remainingMicros || !state.remainingSlots) {
      return Promise.resolve(false);
    }
    holds.add(key);
    state.remainingMicros -= reservation.costMicros;
    state.remainingSlots -= 1;
    return Promise.resolve(true);
  });
  const submit = jest.fn<ReturnType<Submit>, Parameters<Submit>>(() =>
    Promise.resolve(adapterResult),
  );
  const secondSubmit = jest.fn<ReturnType<Submit>, Parameters<Submit>>(() =>
    Promise.resolve({
      ...adapterResult,
      usage: { status: 'reported', inputTokens: 19, outputTokens: 0 },
      cost: { status: 'reported', currency: 'USD', amountMicros: 7 },
    }),
  );
  const adapters = [
    { provider: policy.provider, model: policy.model, submit },
    { provider: 'other-fake', model: 'second-model', submit: secondSubmit },
  ];
  const deps: Dependencies = {
    authority: { verifyAppend: (capability) => verified.get(capability), read, atSubmission },
    ledger: { reserve },
    adapters,
    now: () => state.now,
  };
  const coordinator = createOutboundCoordinator(deps);
  return {
    state,
    policy,
    revocation,
    client,
    holds,
    read,
    atSubmission,
    reserve,
    submit,
    secondSubmit,
    adapters,
    grant,
    deps,
    run: (capability = grant()) => coordinator.execute(capability, client.signal),
  };
}

afterEach(() => jest.restoreAllMocks());

describe('unwired outbound execution boundary', () => {
  it('denies by default and requires independently verified append facts', async () => {
    const f = setup();
    approve();
    const forgery = {
      question: entry.question,
      tenantId: 'tenant-canary',
    } as unknown as ConversationGrant<'append'>;
    await expect(createOutboundCoordinator().execute(forgery, f.client.signal)).resolves.toEqual(
      notSubmitted,
    );
    await expect(f.run(forgery)).resolves.toEqual(notSubmitted);
    expect(f.read).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('denies an allowed execution policy when the real manifest is pending', async () => {
    const f = setup();
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', () => undefined],
    ['missing policy body', () => ({ minimumRevision: 2, policy: undefined })],
    ['older revision after rollback', (policy: Policy) => ({ minimumRevision: 3, policy })],
  ] as const)('denies %s execution policy despite Product approval', async (_why, snapshot) => {
    approve();
    const f = setup();
    f.state.snapshot = snapshot(f.policy);
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });

  it.each([
    ['default off', { enabled: false }],
    ['expired policy', { expiresAtMs: start }],
    ['future policy', { validFromMs: start + 1 }],
    ['retired catalog', { catalogVersion: 'workphelo-product-guidance-v2' }],
    ['wrong entry', { entryId: 'other-entry' }],
    ['wrong purpose', { purpose: 'other' }],
    ['different digest', { contentSha256: 'a'.repeat(64) }],
    ['wrong provider', { provider: 'other-provider' }],
    ['wrong model', { model: 'other-model' }],
    ['unsupported currency code', { currency: 'ZZZ' }],
    ['unrecognized pricing revision format', { pricingRevision: '' }],
    ['missing token ceiling', { maxOutputTokens: undefined }],
    ['invalid unit cost', { outputCostMicrosPerToken: NaN }],
    ['excess request cost', { maxCostMicros: 399 }],
    ['unsafe cost arithmetic', { maxInputTokens: Number.MAX_SAFE_INTEGER }],
    ['oversize input', { maxInputBytes: 1 }],
    ['oversize expected response', { maxResponseBytes: 1 }],
    ['unbounded timeout', { timeoutMs: 30_000 }],
  ])('denies %s before reserving or invoking an adapter', async (_why, changes) => {
    approve();
    const f = setup();
    f.state.snapshot = { minimumRevision: 2, policy: { ...f.policy, ...changes } as Policy };
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('keeps the original builder contract and sends only the canonical pair', async () => {
    approve();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    const f = setup();
    const content = { question: entry.question, answer: entry.answer };
    expect(buildApprovedGuidanceInput(entry.question)).toStrictEqual(content);
    expect(authorizeGuidance(entry.question, start)).toStrictEqual({
      binding: {
        catalogVersion: pending.catalogVersion,
        entryId: entry.id,
        purpose: pending.purpose,
        contentSha256: pending.contentSha256,
      },
      expiresAtMs: Date.parse(expiry),
      input: content,
    });
    await expect(f.run()).resolves.toEqual(completed);
    expect(f.submit).toHaveBeenCalledTimes(1);
    const [request] = f.submit.mock.calls[0];
    expect(request).toStrictEqual({
      input: content,
      model: 'fixed-model',
      maxOutputTokens: 100,
      deadlineAtMs: start + 2_000,
      signal: request.signal,
    });
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(Object.isFrozen(request)).toBe(true);
    expect(Object.isFrozen(request.input)).toBe(true);
    expect(f.secondSubmit).not.toHaveBeenCalled();
    expect(f.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-canary',
        ownerUserId: 'owner-canary',
        operationId: 'operation-1',
        requests: 1,
        inputTokens: 200,
        outputTokens: 100,
        costMicros: 400,
        policyRevision: 2,
        pricingRevision: 'price-1',
        currency: 'USD',
      }),
      expect.anything(),
    );
    expect(f.holds.size).toBe(1);
  });

  it.each([
    ['augmented question', entry.question + ' private data'],
    ['leading whitespace', ' ' + entry.question],
    ['invisible Unicode', entry.question + '\u200b'],
    ['history array', [{ role: 'user', content: entry.question }]],
    ['caller payload', { question: entry.question, answer: 'caller-supplied' }],
  ])('denies %s as a selector for exact server guidance', async (_why, question) => {
    approve();
    const f = setup();
    await expect(f.run(f.grant({ question: question as string }))).resolves.toEqual(notSubmitted);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it.each([
    [
      'emergency stop',
      (f: ReturnType<typeof setup>) => {
        f.state.snapshot = undefined;
      },
    ],
    ['revocation of Product approval', () => approve('revoked')],
    [
      'execution revision change',
      (f: ReturnType<typeof setup>) => {
        f.state.snapshot = { minimumRevision: 3, policy: { ...f.policy, revision: 3 } };
      },
    ],
    [
      'fallback to older policy',
      (f: ReturnType<typeof setup>) => {
        f.state.snapshot = { minimumRevision: 3, policy: f.policy };
      },
    ],
    [
      'unversioned model change to another registered adapter',
      (f: ReturnType<typeof setup>) => {
        const { provider, model } = f.adapters[1];
        f.state.snapshot = { minimumRevision: 2, policy: { ...f.policy, provider, model } };
      },
    ],
    [
      'unversioned pricing change',
      (f: ReturnType<typeof setup>) => {
        f.state.snapshot = {
          minimumRevision: 2,
          policy: { ...f.policy, pricingRevision: 'price-2' },
        };
      },
    ],
  ] as const)('rechecks %s at the final submission fence', async (_why, change) => {
    approve();
    const f = setup();
    f.atSubmission.mockImplementation((_signal, dispatch) => {
      change(f);
      dispatch(f.state.snapshot, f.revocation.signal);
      return Promise.resolve();
    });
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.reserve).toHaveBeenCalledTimes(1);
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.secondSubmit).not.toHaveBeenCalled();
  });

  it('clips dispatch to Product expiry and the verified request or policy deadline', async () => {
    for (const duration of [250, 500, 2_000]) {
      const f = setup();
      approve('approved', new Date(start + (duration === 250 ? 250 : 4_000)).toISOString());
      const grant = f.grant({ deadlineAtMs: start + (duration === 500 ? 500 : 5_000) });
      f.atSubmission.mockImplementation((_signal, dispatch) => {
        f.state.now = start + duration;
        dispatch(f.state.snapshot, f.revocation.signal);
        return Promise.resolve();
      });
      await expect(f.run(grant)).resolves.toEqual({
        ...notSubmitted,
        code: 'DEADLINE_EXCEEDED',
      });
      expect(f.submit).not.toHaveBeenCalled();
    }
  });

  it('denies authority and ledger failures without leaking their diagnostics', async () => {
    approve();
    const f = setup();
    f.read.mockRejectedValueOnce(new Error('private authority canary'));
    f.reserve.mockRejectedValueOnce(new Error('private ledger canary'));
    await expect(f.run()).resolves.toEqual(notSubmitted);
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('keeps an uncertain ledger write closed to both the first call and retry', async () => {
    approve();
    const f = setup();
    const original = f.reserve.getMockImplementation()!;
    f.reserve.mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('lost acknowledgement');
    });
    await expect(f.run()).resolves.toEqual(notSubmitted);
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.holds.size).toBe(1);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('admits one concurrent attempt across coordinators sharing the simulated ledger', async () => {
    approve();
    const f = setup();
    f.state.remainingSlots = 3;
    f.state.remainingMicros = 1_200;
    const second = createOutboundCoordinator(f.deps);
    const results = await Promise.all([f.run(), second.execute(f.grant(), f.client.signal)]);
    expect(results).toContainEqual(notSubmitted);
    expect(results).toContainEqual(completed);
    expect(f.submit).toHaveBeenCalledTimes(1);
  });

  it.each(['remainingSlots', 'remainingMicros'] as const)(
    'fails closed on exhausted %s',
    async (limit) => {
      approve();
      const f = setup();
      f.state[limit] = 0;
      await expect(f.run()).resolves.toEqual(notSubmitted);
      expect(f.submit).not.toHaveBeenCalled();
    },
  );

  it('never dispatches twice when a broken authority invokes the callback twice', async () => {
    approve();
    const f = setup();
    f.atSubmission.mockImplementation((_signal, dispatch) => {
      dispatch(f.state.snapshot, f.revocation.signal);
      dispatch(f.state.snapshot, f.revocation.signal);
      return Promise.resolve();
    });
    await expect(f.run()).resolves.toMatchObject({ status: 'completed' });
    expect(f.submit).toHaveBeenCalledTimes(1);
  });

  it('disables a callback retained by the authority after its decision completes', async () => {
    approve();
    const f = setup();
    let saved: Parameters<Authority['atSubmission']>[1] | undefined;
    f.atSubmission.mockImplementation((_signal, dispatch) => {
      saved = dispatch;
      return Promise.resolve();
    });
    await expect(f.run()).resolves.toEqual(notSubmitted);
    saved?.(f.state.snapshot, f.revocation.signal);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('cancels before adapter invocation without releasing a claimed attempt', async () => {
    approve();
    const f = setup();
    f.atSubmission.mockImplementation((_signal, dispatch) => {
      f.client.abort('private cancellation canary');
      dispatch(f.state.snapshot, f.revocation.signal);
      return Promise.resolve();
    });
    await expect(f.run()).resolves.toEqual({ ...notSubmitted, code: 'CANCELLED' });
    expect(f.holds.size).toBe(1);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('propagates revocation after dispatch and retains the attempt and budget hold', async () => {
    approve();
    const f = setup();
    f.submit.mockImplementationOnce(({ signal }) => {
      f.revocation.abort('private revocation canary');
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toMatchObject({ name: 'AbortError' });
      return Promise.resolve(adapterResult);
    });
    await expect(f.run()).resolves.toEqual({ ...unknown, code: 'CANCELLED' });
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.holds.size).toBe(1);
    expect(f.state.remainingMicros).toBe(0);
  });

  it('times out an adapter that ignores cancellation and keeps its claim', async () => {
    approve();
    const f = setup();
    f.state.snapshot = { minimumRevision: 2, policy: { ...f.policy, timeoutMs: 50 } };
    f.submit.mockImplementationOnce(() => new Promise(() => undefined));
    await expect(f.run()).resolves.toEqual({ ...unknown, code: 'DEADLINE_EXCEEDED' });
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.submit.mock.calls[0][0].signal.aborted).toBe(true);
    expect(f.state.remainingMicros).toBe(0);
  });

  it('suppresses a response if the simulated clock becomes invalid after dispatch', async () => {
    approve();
    const f = setup();
    f.submit.mockImplementationOnce(() => {
      f.state.now = NaN;
      return Promise.resolve(adapterResult);
    });
    await expect(f.run()).resolves.toEqual(unknown);
  });

  it('retains the worst-case hold after a adapter failure and never retries it', async () => {
    approve();
    const f = setup();
    f.submit.mockRejectedValueOnce(new Error('raw response, secret and tenant canaries'));
    await expect(f.run()).resolves.toEqual(unknown);
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.state.remainingMicros).toBe(0);
  });

  it.each([
    'not JSON',
    JSON.stringify({ answer: entry.answer + ' private text' }),
    JSON.stringify({ answer: entry.answer, tool: 'unapproved tool' }),
    '{"answer":"duplicate",' + JSON.stringify({ answer: entry.answer }).slice(1),
    JSON.stringify({ answer: 'x'.repeat(2_001) }),
    { answer: entry.answer },
  ])('rejects invalid output and never returns its content', async (output) => {
    approve();
    const f = setup();
    f.submit.mockResolvedValueOnce({ ...adapterResult, text: output } as ExternalInferenceResponse);
    await expect(f.run()).resolves.toEqual(invalidResponse);
    expect(f.holds.size).toBe(1);
  });
});

describe('provider-neutral adapter selection and accounting', () => {
  it('selects the second adapter only when the current policy names its exact pair', async () => {
    approve();
    const f = setup();
    const { provider, model } = f.adapters[1];
    f.state.snapshot = { minimumRevision: 2, policy: { ...f.policy, provider, model } };

    const result = await f.run();
    expect(result).toStrictEqual({
      ...completed,
      usage: { status: 'reported', inputTokens: 19, outputTokens: 0 },
      cost: { status: 'reported', currency: 'USD', amountMicros: 7 },
    });
    if (result.status !== 'completed') throw new Error('Expected a completed execution');
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.usage)).toBe(true);
    expect(Object.isFrozen(result.cost)).toBe(true);
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.secondSubmit).toHaveBeenCalledTimes(1);
    expect(f.secondSubmit).toHaveBeenCalledWith(expect.objectContaining({ model }));
    expect(f.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ provider, model, costMicros: 400, currency: 'USD' }),
      expect.any(AbortSignal),
    );
    expect(f.state.remainingMicros).toBe(0);
    expect(f.holds.size).toBe(1);
  });

  it.each([
    ['empty registry', (f: ReturnType<typeof setup>) => f.adapters.splice(0)],
    ['duplicate registration', (f: ReturnType<typeof setup>) => f.adapters.push(f.adapters[0])],
    [
      'two implementations for the same pair',
      (f: ReturnType<typeof setup>) =>
        f.adapters.push({ ...f.adapters[0], submit: f.secondSubmit }),
    ],
  ] as const)('rejects %s before reserving or calling either adapter', async (_why, change) => {
    approve();
    const f = setup();
    change(f);
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.secondSubmit).not.toHaveBeenCalled();
  });

  it('rejects adapter replacement at the submission fence and keeps the claim', async () => {
    approve();
    const f = setup();
    f.atSubmission.mockImplementation((_signal, dispatch) => {
      f.adapters[0] = { ...f.adapters[0], submit: f.secondSubmit };
      dispatch(f.state.snapshot, f.revocation.signal);
      return Promise.resolve();
    });
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.holds.size).toBe(1);
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.secondSubmit).not.toHaveBeenCalled();
  });

  it('never substitutes an adapter or resubmits an operation under a new policy', async () => {
    approve();
    const f = setup();
    f.state.remainingMicros = 800;
    f.state.remainingSlots = 2;
    f.submit.mockResolvedValueOnce({ status: 'failed', code: 'RATE_LIMITED' });
    await expect(f.run()).resolves.toEqual({ ...unknown, code: 'RATE_LIMITED' });
    expect(f.secondSubmit).not.toHaveBeenCalled();

    const { provider, model } = f.adapters[1];
    f.state.snapshot = {
      minimumRevision: 3,
      policy: { ...f.policy, revision: 3, provider, model },
    };
    await expect(f.run()).resolves.toEqual(notSubmitted);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.secondSubmit).not.toHaveBeenCalled();
    expect(f.state.remainingMicros).toBe(400);
    expect(f.holds.size).toBe(1);
  });

  it('keeps a synchronous exception behind the unknown-submission boundary', async () => {
    approve();
    const f = setup();
    f.submit.mockImplementationOnce(() => {
      throw new Error('raw adapter diagnostics');
    });
    await expect(f.run()).resolves.toEqual(unknown);
    expect(f.holds.size).toBe(1);
    expect(f.state.remainingMicros).toBe(0);
    expect(f.secondSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ['missing usage', { usage: undefined }],
    ['missing cost', { cost: undefined }],
    ['negative tokens', { usage: { status: 'reported', inputTokens: -1, outputTokens: 0 } }],
    ['fractional tokens', { usage: { status: 'reported', inputTokens: 1.5, outputTokens: 0 } }],
    [
      'unsafe token count',
      { usage: { status: 'reported', inputTokens: Number.MAX_SAFE_INTEGER + 1, outputTokens: 0 } },
    ],
    [
      'tokens outside the reservation',
      { usage: { status: 'reported', inputTokens: 0, outputTokens: 101 } },
    ],
    ['negative cost', { cost: { status: 'reported', currency: 'USD', amountMicros: -1 } }],
    ['fractional micros', { cost: { status: 'reported', currency: 'USD', amountMicros: 0.1 } }],
    [
      'unsafe cost',
      { cost: { status: 'reported', currency: 'USD', amountMicros: Number.MAX_SAFE_INTEGER + 1 } },
    ],
    ['non-finite cost', { cost: { status: 'reported', currency: 'USD', amountMicros: Infinity } }],
    [
      'cost outside the reservation',
      { cost: { status: 'reported', currency: 'USD', amountMicros: 401 } },
    ],
    ['unapproved currency', { cost: { status: 'reported', currency: 'EUR', amountMicros: 0 } }],
    ['malformed currency', { cost: { status: 'reported', currency: 'usd', amountMicros: 0 } }],
    ['extra data', { diagnostics: 'secret canary' }],
  ])('rejects %s in the adapter result and retains the entire hold', async (_why, adjustment) => {
    approve();
    const f = setup();
    f.submit.mockResolvedValueOnce({
      ...adapterResult,
      ...adjustment,
    } as ExternalInferenceResponse);
    await expect(f.run()).resolves.toEqual(invalidResponse);
    expect(f.state.remainingMicros).toBe(0);
    expect(f.holds.size).toBe(1);
  });

  it('preserves an explicit reported zero while retaining the full reservation', async () => {
    approve();
    const f = setup();
    const cost = { status: 'reported', currency: 'USD', amountMicros: 0 } as const;
    f.submit.mockResolvedValueOnce({ ...adapterResult, cost });
    await expect(f.run()).resolves.toStrictEqual({ ...completed, cost });
    expect(f.state.remainingMicros).toBe(0);
    expect(f.holds.size).toBe(1);
  });

  it.each([
    { status: 'failed', code: 'raw vendor diagnostics' },
    { status: 'failed', code: 'UNAVAILABLE', submissionState: 'NOT_SUBMITTED' },
  ])('rejects arbitrary failure codes and adapter-supplied submission state', async (failure) => {
    approve();
    const f = setup();
    f.submit.mockResolvedValueOnce(failure as ExternalInferenceResponse);
    await expect(f.run()).resolves.toEqual(invalidResponse);
    expect(f.holds.size).toBe(1);
  });

  it('treats accessors and proxies as invalid without invoking their code', async () => {
    approve();
    const f = setup();
    const get = jest.fn(() => {
      throw new Error('unexpected access');
    });
    const outputs = [
      Object.defineProperty({ ...adapterResult }, 'usage', { get }),
      new Proxy(adapterResult, { ownKeys: get }),
    ];
    f.state.remainingMicros = 800;
    f.state.remainingSlots = 2;
    for (const [index, output] of outputs.entries()) {
      f.submit.mockResolvedValueOnce(output);
      await expect(f.run(f.grant({ operationId: `operation-${index}` }))).resolves.toEqual(
        invalidResponse,
      );
    }
    expect(get).not.toHaveBeenCalled();
    expect(f.holds.size).toBe(2);
  });
});
