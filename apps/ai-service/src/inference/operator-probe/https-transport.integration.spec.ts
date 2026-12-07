import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as tcpConnect, createServer as createTcpServer, type Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer, type TLSSocket } from 'node:tls';
import { PrismaClient } from '../../../prisma/generated/client';
import * as approval from '../approved-guidance-input';
import {
  OPENAI_RESPONSES_ENDPOINT,
  OPENAI_RESPONSES_MODEL,
  serializeOpenAiResponsesBody,
} from '../openai-responses.adapter';
import { type ProbeTransport } from './egress';
import { grantMessage, sha256 } from './grant';
import { createLoopbackProbeHttpsTransport } from './https-transport';
import { createProbeLedger } from './ledger';
import { activationFingerprint, runOperatorProbe, type ProbeConfiguration } from './runner';

const databaseUrl = process.env.AI_PROBE_HTTPS_TEST_DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const keys = generateKeyPairSync('ed25519');
const issuer = { id: 'fixture-issuer', publicKey: keys.publicKey };
const project = 'proj_fixture';
const operator = 'fixture-operator';
const credential = 'fixture-no-live-credential';
const input = { question: 'Fixture question?', answer: 'Fixture answer.' };
const body = serializeOpenAiResponsesBody(input, 128);
const binding = {
  catalogVersion: 'fixture-v1',
  entryId: 'fixture-entry',
  purpose: 'external-product-guidance',
  contentSha256: 'a'.repeat(64),
} as const;

function configuration(timeoutMs = 2500): ProbeConfiguration {
  const now = Date.now();
  return {
    question: input.question,
    maxEnvelopeBytes: 8192,
    grant: {
      issuer: issuer.id,
      operatorId: operator,
      operationId: 'fixture-https-operation',
      policyRevision: 3,
      contentSha256: binding.contentSha256,
      envelopeSha256: sha256(body),
      destination: OPENAI_RESPONSES_ENDPOINT,
      model: OPENAI_RESPONSES_MODEL,
      project,
      pricingRevision: 'fixture-pricing',
      budgetMicros: 1000,
      expiresAtMs: now + 10_000,
      activationExpiresAtMs: now + 15_000,
    },
    policy: {
      ...binding,
      enabled: true,
      revision: 3,
      validFromMs: now - 100,
      expiresAtMs: now + 15_000,
      provider: 'openai',
      model: OPENAI_RESPONSES_MODEL,
      pricingRevision: 'fixture-pricing',
      currency: 'USD',
      timeoutMs,
      maxInputBytes: 2048,
      maxResponseBytes: 4096,
      maxInputTokens: 200,
      maxOutputTokens: 128,
      inputCostMicrosPerToken: 1,
      outputCostMicrosPerToken: 2,
      maxCostMicros: 1000,
    },
  };
}

function signed(config: ProbeConfiguration): string {
  return sign(null, Buffer.from(grantMessage(config.grant)), keys.privateKey).toString('base64url');
}

function providerBody() {
  return JSON.stringify({
    object: 'response',
    id: 'resp_fixture',
    model: OPENAI_RESPONSES_MODEL,
    status: 'completed',
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({ answer: input.answer }),
            annotations: [],
          },
        ],
      },
    ],
  });
}

type Reply = 'ok' | 'chunked' | 'timeout' | 'reset' | 'malformed' | 'oversized' | 'redirect';

function tlsFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'probe-tls-'));
  try {
    const certFile = join(directory, 'cert.pem');
    const keyFile = join(directory, 'key.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost',
        '-keyout',
        keyFile,
        '-out',
        certFile,
      ],
      { stdio: 'ignore' },
    );
    return { cert: readFileSync(certFile), key: readFileSync(keyFile) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function until(check: () => boolean) {
  for (let count = 0; count < 200; count++) {
    if (check()) return;
    await delay(5);
  }
  throw new Error('Loopback observation did not arrive');
}

type Observation = {
  socket: TLSSocket;
  bytes: Buffer;
  complete: number;
  responses: number;
  ended: boolean;
};

function observe(socket: TLSSocket, behavior: () => Reply): Observation {
  const event: Observation = {
    socket,
    bytes: Buffer.alloc(0),
    complete: 0,
    responses: 0,
    ended: false,
  };
  socket.on('error', () => undefined);
  socket.once('close', () => {
    event.ended = true;
  });
  socket.on('data', (chunk: Buffer) => {
    event.bytes = Buffer.concat([event.bytes, chunk]);
    const end = event.bytes.indexOf('\r\n\r\n');
    if (end < 0) return;
    const header = event.bytes.subarray(0, end).toString('ascii');
    const length = /^content-length: (\d+)$/im.exec(header);
    if (!length || event.bytes.byteLength < end + 4 + Number(length[1])) return;
    event.complete++;
    if (event.complete !== 1) return;
    if (behavior() === 'timeout') return;
    if (behavior() === 'reset') {
      socket.destroy();
      return;
    }
    const data =
      behavior() === 'malformed'
        ? '{'
        : behavior() === 'oversized'
          ? 'a'.repeat(6000)
          : providerBody();
    const status = behavior() === 'redirect' ? '302 Found' : '200 OK';
    const location =
      behavior() === 'redirect' ? 'Location: https://127.0.0.1/redirect-target\r\n' : '';
    event.responses++;
    if (behavior() === 'chunked') {
      const chunks = [data.slice(0, 17), data.slice(17)]
        .map((piece) => Buffer.byteLength(piece).toString(16) + '\r\n' + piece + '\r\n')
        .join('');
      socket.end(
        'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n' +
          'Connection: close\r\n\r\n' +
          chunks +
          '0\r\n\r\n',
      );
      return;
    }
    socket.end(
      `HTTP/1.1 ${status}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(data)}\r\nX-Request-Id: req_fixture\r\n${location}Connection: close\r\n\r\n${data}`,
    );
  });
  return event;
}

async function truncateAfterFirstTlsRecord(peerPort: number) {
  const sockets = new Set<Socket>();
  let cutting = false;
  let forwarded = false;
  let pending = Buffer.alloc(0);
  const proxy = createTcpServer((client) => {
    const upstream = tcpConnect(peerPort, '127.0.0.1');
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.once('close', () => sockets.delete(socket));
    }
    upstream.pipe(client);
    client.on('data', (data: Buffer) => {
      if (!cutting) {
        upstream.write(data);
        return;
      }
      if (forwarded) return;
      pending = Buffer.concat([pending, data]);
      if (pending.length < 5) return;
      const end = 5 + pending.readUInt16BE(3);
      if (pending.length < end) return;
      forwarded = true;
      // Write the first complete TLS record and drop subsequent ciphertext.
      upstream.end(pending.subarray(0, end));
    });
  });
  const ready = once(proxy, 'listening');
  proxy.listen(0, '127.0.0.1');
  await ready;
  const address = proxy.address();
  if (!address || typeof address === 'string') throw new Error('Invalid fault proxy address');
  return {
    port: address.port,
    cut: () => {
      cutting = true;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      const closed = once(proxy, 'close');
      proxy.close();
      await closed;
    },
  };
}

integration('operator probe over real loopback HTTPS and disposable PostgreSQL', () => {
  let db: PrismaClient;
  let config: ProbeConfiguration;
  let peer: ReturnType<typeof createServer>;
  let port: number;
  let certificates: ReturnType<typeof tlsFixture>;
  let stop: AbortController;
  let observations: Observation[];
  let reply: Reply;
  let ledger: ReturnType<typeof createProbeLedger>;

  beforeAll(async () => {
    if (databaseUrl !== 'postgresql://fixture@127.0.0.1:54416/workphelo_ai_https_test')
      throw new Error('Disposable loopback HTTPS ledger required');
    db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    certificates = tlsFixture();
    await db.$connect();
  });

  beforeEach(async () => {
    observations = [];
    reply = 'ok';
    stop = new AbortController();
    peer = createServer({ ...certificates, ALPNProtocols: ['http/1.1'] }, (socket) => {
      observations.push(observe(socket, () => reply));
    });
    const listening = once(peer, 'listening');
    peer.listen(0, '127.0.0.1');
    await listening;
    const address = peer.address();
    if (!address || typeof address === 'string') throw new Error('Invalid fixture address');
    port = address.port;
    config = configuration();
    ledger = createProbeLedger(db);
    await db.$executeRaw`TRUNCATE operator_probe.attempt, operator_probe.activation`;
    await db.$executeRaw`
      INSERT INTO operator_probe.activation (fingerprint, enabled, expires_at, budget_micros)
      VALUES (${activationFingerprint(config)}, true, ${new Date(config.grant.activationExpiresAtMs)}, 1000)
    `;
    jest.spyOn(approval, 'authorizeGuidance').mockReturnValue({
      binding,
      input,
      expiresAtMs: config.grant.activationExpiresAtMs,
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    for (const item of observations) item.socket.destroy();
    if (peer?.listening) {
      const done = once(peer, 'close');
      peer.close();
      await done;
    }
  });
  afterAll(async () => db?.$disconnect());

  const revoke = () => db.$executeRaw`UPDATE operator_probe.activation SET enabled = false`;
  const transport = () =>
    createLoopbackProbeHttpsTransport(project, stop.signal, port, certificates.cert);
  const execute = (
    candidate = config,
    options: {
      selected?: ProbeTransport;
      signature?: string;
      ledger?: Partial<ReturnType<typeof createProbeLedger>>;
    } = {},
  ) =>
    runOperatorProbe(
      candidate,
      {
        issuer,
        apiKey: credential,
        transport: options.selected ?? transport(),
        ledger: { ...ledger, ...options.ledger },
      },
      operator,
      options.signature ?? signed(candidate),
      new AbortController().signal,
    );

  const held = () =>
    db.$queryRaw<{ hold_micros: bigint }[]>`SELECT hold_micros FROM operator_probe.attempt`;
  const noBytesAfterHandshake = async () => {
    await until(() => observations.length === 1);
    expect(observations[0].bytes.byteLength).toBe(0);
  };

  it('sends exactly one framed request only after final admission, including concurrent duplicates', async () => {
    let release = () => undefined as void;
    const paused = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = execute(config, {
      ledger: {
        async atSubmission(claim, signal, start) {
          await noBytesAfterHandshake();
          await paused;
          await ledger.atSubmission(claim, signal, start);
        },
      },
    });
    await noBytesAfterHandshake();
    const duplicate = await execute();
    await noBytesAfterHandshake();
    release();
    const results = [await first, duplicate];
    expect(results).toContainEqual({ status: 'denied' });
    expect(results).toContainEqual({
      status: 'recorded',
      evidence: {
        submission: 'RESPONSE_RECEIVED',
        providerResponse: true,
        structuredOutput: true,
        exactAnswer: true,
        usage: { status: 'unknown' },
        cost: 'unknown',
        requestId: 'req_fixture',
        responseId: 'resp_fixture',
      },
    });
    expect(observations).toHaveLength(1);
    const [observed] = observations;
    expect(observed.complete).toBe(1);
    expect(observed.responses).toBe(1);
    const end = observed.bytes.indexOf('\r\n\r\n');
    expect(observed.bytes.subarray(0, end).toString('ascii')).toBe(
      [
        'POST /v1/responses HTTP/1.1',
        'Host: api.openai.com',
        'Authorization: Bearer ' + credential,
        'Content-Type: application/json',
        'Content-Length: ' + Buffer.byteLength(body),
        'Connection: close',
      ].join('\r\n'),
    );
    expect(sha256(observed.bytes.subarray(end + 4).toString('utf8'))).toBe(
      config.grant.envelopeSha256,
    );
    await until(() => observed.ended);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it.each([
    'invalid signature',
    'expired',
    'pending approval',
    'destination',
    'project',
    'model',
    'body',
  ])('rejects %s before dialing', async (reason) => {
    const altered = { ...config, grant: { ...config.grant } };
    if (reason === 'expired') altered.grant.expiresAtMs = Date.now() - 10;
    if (reason === 'pending approval') jest.mocked(approval.authorizeGuidance).mockRestore();
    if (reason === 'destination') altered.grant.destination += '/elsewhere';
    if (reason === 'project') altered.grant.project += '_elsewhere';
    if (reason === 'model') altered.grant.model += '-elsewhere';
    if (reason === 'body') altered.grant.envelopeSha256 = 'b'.repeat(64);
    expect(
      await execute(altered, reason === 'invalid signature' ? { signature: 'invalid' } : {}),
    ).toEqual({ status: 'denied' });
    expect(observations).toHaveLength(0);
    expect(await held()).toEqual([]);
  });

  it.each([
    'method',
    'path',
    'body',
    'authorization',
    'framing',
    'forged admission',
    'deferred admission',
  ])('rejects tampered %s after staging', async (reason) => {
    const base = transport();
    const selected: ProbeTransport = {
      ...base,
      initiate(endpoint, request, admission) {
        if (reason === 'method') request.method = 'PUT';
        if (reason === 'path') endpoint += '/elsewhere';
        if (reason === 'body') request.body = body + ' ';
        if (reason === 'authorization')
          request.headers = { Authorization: 'Bearer other', 'Content-Type': 'application/json' };
        if (reason === 'framing')
          request.headers = {
            Authorization: 'Bearer ' + credential,
            'Content-Type': 'application/json',
            'Content-Length': '1',
          };
        if (reason === 'forged admission') admission = Symbol();
        if (reason === 'deferred admission') {
          return Promise.resolve().then(() => base.initiate(endpoint, request, admission));
        }
        return base.initiate(endpoint, request, admission);
      },
    };
    expect(await execute(config, { selected })).toMatchObject({
      status: 'recorded',
      evidence: { submission: 'UNKNOWN' },
    });
    await noBytesAfterHandshake();
    expect(await execute()).toEqual({ status: 'denied' });
    await until(() => observations[0].ended);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it('does not dial after revocation on a committed claim', async () => {
    expect(
      await execute(config, {
        ledger: {
          async reserve(claim) {
            const ok = await ledger.reserve(claim);
            await revoke();
            return ok;
          },
        },
      }),
    ).toMatchObject({ status: 'recorded', evidence: { submission: 'NOT_SUBMITTED' } });
    expect(observations).toHaveLength(0);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it.each(['revoked', 'emergency stop', 'authority lost', 'product revoked'])(
    'holds and sends zero bytes when %s after TLS and before admission',
    async (reason) => {
      expect(
        await execute(config, {
          ledger: {
            async atSubmission(claim, signal, start) {
              await noBytesAfterHandshake();
              if (reason === 'revoked') await revoke();
              if (reason === 'emergency stop') stop.abort();
              if (reason === 'product revoked')
                jest.mocked(approval.authorizeGuidance).mockReturnValue(undefined);
              if (reason === 'authority lost') {
                await db.$transaction(
                  (tx) => tx.$queryRaw`SELECT pg_terminate_backend(pg_backend_pid())`,
                );
              }
              await ledger.atSubmission(claim, signal, start);
            },
          },
        }),
      ).toMatchObject({ status: 'recorded', evidence: { submission: 'NOT_SUBMITTED' } });
      await noBytesAfterHandshake();
      await until(() => observations[0].ended);
      await noBytesAfterHandshake();
      expect(await held()).toEqual([{ hold_micros: 456n }]);
    },
  );

  it('admits first when revocation waits behind the final transaction', async () => {
    let revocation: Promise<number> | undefined;
    const base = transport();
    const result = await execute(config, {
      selected: {
        ...base,
        initiate(endpoint, request, admission) {
          revocation = revoke();
          return base.initiate(endpoint, request, admission);
        },
      },
    });
    expect(result).toMatchObject({
      status: 'recorded',
      evidence: { submission: 'RESPONSE_RECEIVED' },
    });
    expect(await revocation).toBe(1);
    expect(observations[0].complete).toBe(1);
    expect(await execute()).toEqual({ status: 'denied' });
  });

  it('records uncertainty when database authority fails after observed write', async () => {
    reply = 'timeout';
    expect(
      await execute(config, {
        ledger: {
          async atSubmission(claim, signal, start) {
            await ledger.atSubmission(claim, signal, start);
            await until(() => observations[0]?.complete === 1);
            await db.$transaction(
              (tx) => tx.$queryRaw`SELECT pg_terminate_backend(pg_backend_pid())`,
            );
          },
        },
      }),
    ).toMatchObject({ status: 'recorded', evidence: { submission: 'UNKNOWN', cost: 'unknown' } });
    await until(() => observations[0].ended);
    expect(observations).toHaveLength(1);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it.each(['timeout', 'reset', 'malformed', 'oversized', 'redirect'] as const)(
    'consumes the claim on %s without retry or redirect',
    async (behavior) => {
      reply = behavior;
      expect(await execute()).toMatchObject({
        status: 'recorded',
        evidence: { submission: 'UNKNOWN', exactAnswer: false, cost: 'unknown' },
      });
      expect(observations).toHaveLength(1);
      expect(observations[0].bytes.byteLength).toBeGreaterThan(0);
      expect(observations[0].complete).toBe(1);
      await until(() => observations[0].ended);
      ledger = createProbeLedger(db);
      expect(await execute()).toEqual({ status: 'denied' });
      expect(observations).toHaveLength(1);
      expect(await held()).toEqual([{ hold_micros: 456n }]);
    },
    10_000,
  );

  it('consumes an attempt when the peer actually receives only a partial HTTP frame', async () => {
    const fault = await truncateAfterFirstTlsRecord(port);
    try {
      const selected = createLoopbackProbeHttpsTransport(
        project,
        stop.signal,
        fault.port,
        certificates.cert,
        512,
      );
      expect(
        await execute(config, {
          selected,
          ledger: {
            async atSubmission(claim, signal, start) {
              await noBytesAfterHandshake();
              fault.cut();
              await ledger.atSubmission(claim, signal, start);
            },
          },
        }),
      ).toMatchObject({ status: 'recorded', evidence: { submission: 'UNKNOWN' } });
      expect(observations[0].bytes.byteLength).toBe(512);
      expect(observations[0].complete).toBe(0);
      expect(observations[0].responses).toBe(0);
      expect(await execute()).toEqual({ status: 'denied' });
      expect(observations).toHaveLength(1);
    } finally {
      await fault.close();
    }
  });

  it('closes a connection on emergency stop after the peer observes the admitted request', async () => {
    reply = 'timeout';
    const result = execute();
    await until(() => observations[0]?.complete === 1);
    stop.abort();
    expect(await result).toMatchObject({ status: 'recorded', evidence: { submission: 'UNKNOWN' } });
    await until(() => observations[0].ended);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it('parses a bounded chunked HTTPS response without a second request', async () => {
    reply = 'chunked';
    expect(await execute()).toMatchObject({
      status: 'recorded',
      evidence: { submission: 'RESPONSE_RECEIVED', exactAnswer: true, cost: 'unknown' },
    });
    expect(observations).toHaveLength(1);
    expect(observations[0].complete).toBe(1);
    expect(observations[0].responses).toBe(1);
  });

  it('fails the handshake when the peer certificate is untrusted without sending HTTP bytes', async () => {
    const selected = createLoopbackProbeHttpsTransport(
      project,
      stop.signal,
      port,
      tlsFixture().cert,
    );
    expect(await execute(config, { selected })).toMatchObject({
      status: 'recorded',
      evidence: { submission: 'NOT_SUBMITTED' },
    });
    expect(observations.every(({ bytes }) => bytes.length === 0)).toBe(true);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });

  it('keeps a lost commit acknowledgement consumed after restart without dialing', async () => {
    expect(
      await execute(config, {
        ledger: {
          async reserve(claim) {
            expect(await ledger.reserve(claim)).toBe(true);
            throw new Error('fixture lost acknowledgement');
          },
        },
      }),
    ).toEqual({ status: 'denied' });
    ledger = createProbeLedger(db);
    expect(await execute()).toEqual({ status: 'denied' });
    expect(observations).toHaveLength(0);
    expect(await held()).toEqual([{ hold_micros: 456n }]);
  });
});
