import { generateKeyPairSync, sign } from 'node:crypto';
import { PrismaClient } from '../../../prisma/generated/client';
import * as productApproval from '../approved-guidance-input';
import { EXTERNAL_GUIDANCE_PURPOSE } from '../product-guidance-approvals';
import { createProbeEgress } from './egress';
import { grantMessage, verifyOperatorGrant } from './grant';
import { createProbeLedger } from './ledger';
import { activationFingerprint, runOperatorProbe, type ProbeConfiguration } from './runner';

const databaseUrl = process.env.AI_PROBE_TEST_DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const issuer = { id: 'fixture-issuer', publicKey };
const operatorId = 'fixture-operator';
const input = { question: 'Synthetic question?', answer: 'Synthetic approved answer.' };
const binding = {
  entryId: 'fixture-entry',
  catalogVersion: 'fixture-catalog',
  purpose: EXTERNAL_GUIDANCE_PURPOSE,
  contentSha256: 'a'.repeat(64),
} as const;

function configuration(): ProbeConfiguration {
  const now = Date.now();
  const activationExpiresAtMs = now + 60_000;
  return {
    question: input.question,
    maxEnvelopeBytes: 2048,
    grant: {
      issuer: issuer.id,
      operatorId,
      operationId: 'fixture-operation',
      policyRevision: 3,
      contentSha256: binding.contentSha256,
      envelopeSha256: '025b88b9f8669233154a3687147ac505a43f10a5f06f5002eb71bdc609fe4be3',
      model: 'gpt-6-luna',
      destination: 'https://api.openai.com/v1/responses',
      project: 'proj_fixture',
      pricingRevision: 'fixture-pricing',
      budgetMicros: 4_000,
      expiresAtMs: now + 30_000,
      activationExpiresAtMs,
    },
    policy: {
      ...binding,
      enabled: true,
      revision: 3,
      validFromMs: now - 1000,
      expiresAtMs: activationExpiresAtMs,
      provider: 'openai',
      model: 'gpt-6-luna',
      pricingRevision: 'fixture-pricing',
      currency: 'USD',
      timeoutMs: 5000,
      maxInputBytes: 2048,
      maxResponseBytes: 4096,
      maxInputTokens: 2048,
      maxOutputTokens: 256,
      inputCostMicrosPerToken: 1,
      outputCostMicrosPerToken: 2,
      maxCostMicros: 4000,
    },
  };
}

function signature(config: ProbeConfiguration, message = grantMessage(config.grant)) {
  return sign(null, Buffer.from(message), privateKey).toString('base64url');
}

function response(
  changes: Record<string, unknown> = {},
  content: unknown = [
    { type: 'output_text', text: JSON.stringify({ answer: input.answer }), annotations: [] },
  ],
) {
  return Response.json(
    {
      object: 'response',
      id: 'resp_fixture',
      model: 'gpt-6-luna',
      status: 'completed',
      error: null,
      incomplete_details: null,
      output: [{ type: 'message', role: 'assistant', status: 'completed', content }],
      ...changes,
    },
    { headers: { 'x-request-id': 'req_fixture' } },
  );
}

describe('operator probe grant and transport boundary', () => {
  it('verifies a scoped Ed25519 grant and rejects altered, expired or wrongly scoped evidence', () => {
    const config = configuration();
    const token = signature(config);
    const { grant } = config;
    const verify = (changes = {}, signed = token, holder = operatorId, trustedIssuer = issuer) =>
      verifyOperatorGrant(signed, { ...grant, ...changes }, trustedIssuer, holder, Date.now());
    expect(verify()).toBe(true);
    expect(
      verify({}, signature(config, grantMessage(grant).replace('probe.relay', 'probe.other'))),
    ).toBe(false);
    expect(verify({}, signature(config, grantMessage(grant).replace('grant.v2', 'grant.v1')))).toBe(
      false,
    );
    expect(verify({ destination: 'https://api.openai.com:8443/v1/responses' })).toBe(false);
    expect(verify({}, token, 'wrong-operator')).toBe(false);
    expect(verify({}, token, operatorId, { ...issuer, id: 'wrong-issuer' })).toBe(false);
    expect(
      verify({}, token, operatorId, {
        ...issuer,
        publicKey: generateKeyPairSync('ed25519').publicKey,
      }),
    ).toBe(false);
    expect(verify({}, token.slice(1))).toBe(false);
    for (const changes of [
      { expiresAtMs: Date.now() - 1 },
      { operationId: 'wrong' },
      { project: 'wrong' },
      { model: 'wrong' },
      { policyRevision: 4 },
      { contentSha256: 'b'.repeat(64) },
      { envelopeSha256: 'b'.repeat(64) },
      { pricingRevision: 'wrong' },
      { budgetMicros: 1 },
      { activationExpiresAtMs: grant.activationExpiresAtMs + 1 },
      { issuer: 'wrong' },
    ])
      expect(verify(changes)).toBe(false);
  });

  it('rejects delayed initiation and tampered envelopes before the transport', async () => {
    const initiate = jest.fn();
    const signal = new AbortController().signal;
    const config = configuration();
    const egress = createProbeEgress(
      { initiate, project: config.grant.project, emergencyStop: signal },
      config.grant.project,
      config.grant.envelopeSha256,
    );
    const endpoint = 'https://api.openai.com/v1/responses';
    const request = { body: 'tampered', signal, method: 'POST', redirect: 'error' as const };
    await expect(egress.http(endpoint, request)).rejects.toThrow('Probe egress denied');
    let result: Promise<Response> | undefined;
    egress.withinFence(() => {
      result = egress.http(endpoint, request);
    });
    await expect(result).rejects.toThrow('Probe egress denied');
    expect(initiate).not.toHaveBeenCalled();
  });
});

integration('operator probe with disposable PostgreSQL and simulated OpenAI', () => {
  let db: PrismaClient;
  let config: ProbeConfiguration;
  let ledger: ReturnType<typeof createProbeLedger>;
  let emergency: AbortController;
  let initiate: jest.Mock<Promise<Response>, [string, RequestInit]>;

  beforeAll(async () => {
    const url = new URL(databaseUrl as string);
    if (
      url.protocol !== 'postgresql:' ||
      url.hostname !== '127.0.0.1' ||
      url.port !== '54416' ||
      url.pathname !== '/workphelo_ai_probe_test' ||
      url.username !== 'fixture' ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error('Disposable probe PostgreSQL required');
    db = new PrismaClient({ datasources: { db: { url: url.href } } });
    await db.$connect();
  });

  afterAll(async () => db?.$disconnect());
  beforeEach(async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.reject(new Error('Native fetch is disabled in probe tests')),
      );
    config = configuration();
    ledger = createProbeLedger(db);
    emergency = new AbortController();
    initiate = jest.fn<Promise<Response>, [string, RequestInit]>(() => Promise.resolve(response()));
    await db.$executeRaw`TRUNCATE operator_probe.attempt, operator_probe.activation`;
    await db.$executeRaw`
      INSERT INTO operator_probe.activation (fingerprint, enabled, expires_at, budget_micros)
      VALUES (${activationFingerprint(config)}, true, ${new Date(config.grant.activationExpiresAtMs)}, 4000)
    `;
    jest.spyOn(productApproval, 'authorizeGuidance').mockReturnValue({
      binding,
      expiresAtMs: config.grant.activationExpiresAtMs,
      input,
    });
  });
  afterEach(() => jest.restoreAllMocks());

  const run = (overrides: Partial<ReturnType<typeof createProbeLedger>> = {}, candidate = config) =>
    runOperatorProbe(
      candidate,
      {
        issuer,
        ledger: { ...ledger, ...overrides },
        apiKey: 'synthetic-key-do-not-log',
        transport: { project: config.grant.project, emergencyStop: emergency.signal, initiate },
      },
      operatorId,
      signature(candidate),
      new AbortController().signal,
    );

  const rows = () => db.$queryRaw<
    { hold_micros: bigint; outcome: unknown; verified_cost_micros: bigint | null }[]
  >`
    SELECT hold_micros, outcome, verified_cost_micros FROM operator_probe.attempt
  `;
  const revoke = () => db.$executeRaw`UPDATE operator_probe.activation SET enabled = false`;

  it('claims one attempt under concurrent duplicates, records independent acceptance stages and remains consumed after restart', async () => {
    const results = await Promise.all([run(), run()]);
    expect(results).toContainEqual({ status: 'denied' });
    expect(results).toContainEqual({
      status: 'recorded',
      evidence: {
        submission: 'RESPONSE_RECEIVED',
        exactAnswer: true,
        providerResponse: true,
        structuredOutput: true,
        requestId: 'req_fixture',
        responseId: 'resp_fixture',
        usage: { status: 'unknown' },
        cost: 'unknown',
      },
    });
    expect(await rows()).toMatchObject([{ hold_micros: 2560n, verified_cost_micros: null }]);
    ledger = createProbeLedger(db);
    expect(await run()).toEqual({ status: 'denied' });
    expect(initiate).toHaveBeenCalledTimes(1);
  });

  it('denies missing independent Product approval, mismatched activation and envelope tampering before claiming', async () => {
    const approval = jest.mocked(productApproval.authorizeGuidance);
    approval.mockReturnValueOnce(undefined);
    expect(await run()).toEqual({ status: 'denied' });
    expect(await run({}, { ...config, grant: { ...config.grant, operationId: 'other' } })).toEqual({
      status: 'denied',
    });
    expect(
      await run({}, { ...config, grant: { ...config.grant, envelopeSha256: 'b'.repeat(64) } }),
    ).toEqual({ status: 'denied' });
    expect(await rows()).toEqual([]);
    expect(initiate).not.toHaveBeenCalled();
  });

  it('denies insufficient budget with zero calls', async () => {
    await db.$executeRaw`TRUNCATE operator_probe.attempt, operator_probe.activation`;
    await db.$executeRaw`
      INSERT INTO operator_probe.activation (fingerprint, enabled, expires_at, budget_micros)
      VALUES (${activationFingerprint(config)}, true, ${new Date(config.grant.activationExpiresAtMs)}, 2559)
    `;
    expect(await run()).toEqual({ status: 'denied' });
    expect(await rows()).toEqual([]);
    expect(initiate).not.toHaveBeenCalled();
  });

  it('denies a failed claim transaction with zero calls', async () => {
    expect(
      await run({
        reserve: (claim) => {
          jest.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('transaction failed'));
          return ledger.reserve(claim);
        },
      }),
    ).toEqual({ status: 'denied' });
    expect(await rows()).toEqual([]);
    expect(initiate).not.toHaveBeenCalled();
  });

  it('keeps an acknowledged database commit consumed when acknowledgement is lost to the runner', async () => {
    expect(
      await run({
        reserve: async (claim) => {
          expect(await ledger.reserve(claim)).toBe(true);
          throw new Error('lost acknowledgement');
        },
      }),
    ).toEqual({ status: 'denied' });
    expect(await rows()).toEqual([
      { hold_micros: 2560n, outcome: null, verified_cost_micros: null },
    ]);
    ledger = createProbeLedger(db);
    expect(await run()).toEqual({ status: 'denied' });
    expect(initiate).not.toHaveBeenCalled();
  });

  it('never reopens a reconciled claim or replaces recorded evidence', async () => {
    expect(await run()).toMatchObject({ status: 'recorded', evidence: { cost: 'unknown' } });
    await db.$executeRaw`
      UPDATE operator_probe.attempt SET reconciled_at = clock_timestamp(),
        verified_cost_micros = 7, reconciliation_reference = 'fixture-finance-1'
    `;
    await expect(db.$executeRaw`
      UPDATE operator_probe.attempt SET verified_cost_micros = 0
    `).rejects.toThrow('Probe evidence is immutable');
    expect(await run()).toEqual({ status: 'denied' });
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(await rows()).toMatchObject([{ hold_micros: 2560n, verified_cost_micros: 7n }]);
  });

  it.each(['revocation', 'fence mismatch', 'emergency stop'])(
    'denies %s at the last boundary',
    async (failure) => {
      const result = await run({
        async atSubmission(claim, signal, start) {
          if (failure === 'revocation') await revoke();
          if (failure === 'emergency stop') emergency.abort();
          await ledger.atSubmission(
            failure === 'fence mismatch'
              ? { ...claim, fence: '00000000-0000-0000-0000-000000000001' }
              : claim,
            signal,
            start,
          );
        },
      });
      expect(result).toMatchObject({
        status: 'recorded',
        evidence: { submission: 'NOT_SUBMITTED' },
      });
      expect(initiate).not.toHaveBeenCalled();
      expect(await rows()).toMatchObject([{ hold_micros: 2560n }]);
    },
  );

  it('orders competing revocation after synchronous transport initiation under the policy lock', async () => {
    let revocation: Promise<number> | undefined;
    initiate.mockImplementation(() => {
      revocation = revoke();
      return Promise.resolve(response());
    });
    const result = await run();
    expect(await revocation).toBe(1);
    expect(result).toMatchObject({ status: 'recorded', evidence: { exactAnswer: true } });
    expect(await run()).toEqual({ status: 'denied' });
    expect(initiate).toHaveBeenCalledTimes(1);
  });

  it.each(['lost response', 'timeout', 'refusal', 'malformed', 'incomplete', 'wrong answer'])(
    'keeps a hold and never retries after %s',
    async (failure) => {
      initiate.mockImplementation(async (_endpoint, request) => {
        if (failure === 'lost response') throw new Error('uncertain transport');
        if (failure === 'timeout') {
          return new Promise<Response>((_resolve, reject) => {
            request.signal?.addEventListener('abort', () => reject(new Error('timeout')), {
              once: true,
            });
          });
        }
        if (failure === 'refusal') return response({}, [{ type: 'refusal', refusal: 'fixture' }]);
        if (failure === 'malformed') return response({ output: 'malformed' });
        if (failure === 'incomplete') return response({ status: 'incomplete' });
        return response({}, [{ type: 'output_text', text: '{"answer":"wrong"}', annotations: [] }]);
      });
      expect(await run()).toMatchObject({
        status: 'recorded',
        evidence: {
          submission: 'UNKNOWN',
          exactAnswer: false,
          structuredOutput: failure === 'wrong answer',
        },
      });
      expect(await run()).toEqual({ status: 'denied' });
      expect(initiate).toHaveBeenCalledTimes(1);
      expect(await rows()).toMatchObject([{ hold_micros: 2560n, verified_cost_micros: null }]);
    },
    10_000,
  );
});
