'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { runDiagnostic, requestOnce } = require('./ai-openai-connectivity.cjs');
const adapter = require('../apps/ai-service/dist/inference/openai-responses.adapter.js');
const endpoint = adapter.OPENAI_RESPONSES_ENDPOINT;
const model = adapter.OPENAI_RESPONSES_MODEL;
const purpose = 'workphelo-openai-synthetic-connectivity-once-v1';
const input = {
  question: 'What is the connectivity check response?',
  answer: 'Connectivity check passed.',
};
const body = adapter.serializeOpenAiResponsesBody(input, 128);
const contentSha256 = 'd0917dc676fb53bb4744021da137ee451cd56608b8773bd63f5bc81d9cb50c33';
const envelopeSha256 = 'ab859f67ebee7d19ca0b3ba044e2da69d526970ae717e7da8221f0ef4a898932';
const sha = (value) => createHash('sha256').update(value).digest('hex');
const fixtureKey = 'fixture-key-must-not-appear';
const projectId = 'proj_fixture';
const identity = { hostSha256: sha('fixture-mac'), executionUid: process.getuid() };

function providerReply(answer = input.answer, additions = {}) {
  return Response.json(
    {
      object: 'response',
      id: 'resp_fixture',
      model,
      status: 'completed',
      usage: { input_tokens: 123, output_tokens: 45, total_tokens: 168 },
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: JSON.stringify({ answer }), annotations: [] }],
        },
      ],
      ...additions,
    },
    { headers: { 'x-request-id': 'req_fixture' } },
  );
}

function liveFixture(t, changes = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phase9c-connectivity-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const now = Date.now();
  const bytes = Buffer.from(
    JSON.stringify({
      purpose,
      operationId: 'fixture-one-operation',
      projectId,
      endpoint,
      model,
      contentSha256,
      envelopeSha256,
      ...identity,
      credentialSha256: sha(fixtureKey),
      credentialAttestationRef: 'fixture-private-attestation',
      notBeforeMs: now - 1000,
      expiresAtMs: now + 30_000,
      ...changes,
    }),
  );
  let calls = 0;
  const options = {
    receiptDirectory: directory,
    approvalPin: sha(bytes),
    readApproval: () => bytes,
    readCredential: () => fixtureKey,
    readIdentity: () => identity,
    adapter,
    transport: (project, url, init) => {
      calls++;
      assert.equal(project, projectId);
      assert.equal(url, endpoint);
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'error');
      assert.equal(init.body, body);
      assert.ok(init.signal instanceof AbortSignal);
      return Promise.resolve(providerReply());
    },
  };
  return { bytes, directory, options, calls: () => calls };
}

test('the fixed synthetic fixture has the reviewed content and 552-byte Responses envelope', () => {
  assert.equal(sha(JSON.stringify([purpose, input.question, input.answer])), contentSha256);
  assert.equal(Buffer.byteLength(body), 552);
  assert.equal(sha(body), envelopeSha256);
  const payload = JSON.parse(body);
  assert.deepEqual(JSON.parse(payload.input), input);
  assert.equal(payload.model, model);
  assert.equal(payload.store, false);
  assert.equal(payload.max_output_tokens, 128);
  assert.equal(payload.stream, false);
  assert.equal(payload.background, false);
  assert.deepEqual(payload.tools, []);
  assert.equal(payload.tool_choice, 'none');
  assert.equal(payload.text.format.strict, true);
  assert.equal(payload.conversation, undefined);
  assert.equal(payload.previous_response_id, undefined);
});

test('default CLI dry run exercises the merged adapter without touching network or receipts', async () => {
  const evidence = await runDiagnostic('dry-run', {
    readCredential() {
      assert.fail('dry-run read credential');
    },
    readApproval() {
      assert.fail('dry-run read approval');
    },
    readIdentity() {
      assert.fail('dry-run read execution identity');
    },
    transport() {
      assert.fail('dry-run dialed');
    },
    receiptDirectory: '/not-a-prepared-receipt-directory',
  });
  assert.equal(evidence.mode, 'dry-run');
  assert.equal(evidence.networkAttempts, 0);
  assert.equal(evidence.submission, 'SIMULATED');
  assert.equal(evidence.httpStatus, 200);
  assert.equal(evidence.httpSuccess, true);
  assert.equal(evidence.structuredOutputAccepted, true);
  assert.equal(evidence.exactAnswerAccepted, true);
  assert.equal(evidence.requestBytes, 709);
  assert.equal(
    evidence.envelopeSha256,
    'd9be2789618163b9cf888aadf2e2b124aab2a33933eb9a4cbf8e9e2a9097a8c5',
  );
  assert.equal(evidence.responseId, 'resp_phase9c_fixture');
  assert.deepEqual(evidence.usage, { status: 'unknown' });
  const child = spawnSync(process.execPath, [path.join(__dirname, 'ai-openai-connectivity.cjs')], {
    encoding: 'utf8',
    env: { ...process.env, WORKPHELO_OPENAI_DIAGNOSTIC_API_KEY: fixtureKey },
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(child.stdout).networkAttempts, 0);
  assert.equal((child.stdout + child.stderr).includes(fixtureKey), false);
});

test('CLI live mode remains locked with or without an environment key and rejects arbitrary arguments', () => {
  for (const args of [
    ['--live'],
    ['--model=other'],
    ['--endpoint=https://elsewhere.test'],
    ['--live', '--dry-run'],
  ]) {
    const child = spawnSync(
      process.execPath,
      [path.join(__dirname, 'ai-openai-connectivity.cjs'), ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, WORKPHELO_OPENAI_DIAGNOSTIC_API_KEY: fixtureKey },
      },
    );
    assert.equal(child.status, 1);
    assert.equal(child.stdout, '');
    assert.equal(
      JSON.parse(child.stderr).error,
      args.length === 1 && args[0] === '--live'
        ? 'LIVE_AUTHORIZATION_UNAVAILABLE'
        : 'UNSUPPORTED_ARGUMENTS',
    );
    assert.equal(child.stderr.includes(fixtureKey), false);
  }
});

test('invalid authorization, project, fixture and identity fail before credential access or transport', async (t) => {
  const fixture = liveFixture(t);
  const wrongProject = { ...JSON.parse(fixture.bytes), projectId: 'proj_other' };
  const cases = [
    ['LIVE_AUTHORIZATION_UNAVAILABLE', { approvalPin: null }],
    ['APPROVAL_INVALID', { readApproval: () => undefined }],
    ['APPROVAL_INVALID', { readApproval: () => Buffer.from(JSON.stringify(wrongProject)) }],
    [
      'EXECUTION_IDENTITY_INVALID',
      { readIdentity: () => ({ ...identity, hostSha256: sha('other-mac') }) },
    ],
    [
      'EXECUTION_IDENTITY_INVALID',
      { readIdentity: () => ({ ...identity, executionUid: identity.executionUid + 1 }) },
    ],
    [
      'ENVELOPE_MISMATCH',
      {
        adapter: {
          ...adapter,
          serializeOpenAiResponsesBody: () => body.replace('passed.', 'failed.'),
        },
      },
    ],
    [
      'ENVELOPE_MISMATCH',
      { adapter: { ...adapter, serializeOpenAiResponsesBody: () => 'a'.repeat(2049) } },
    ],
    ['FIXTURE_MISMATCH', { adapter: { ...adapter, OPENAI_RESPONSES_MODEL: 'wrong' } }],
  ];
  for (const [code, overrides] of cases) {
    await assert.rejects(
      runDiagnostic('live', {
        ...fixture.options,
        ...overrides,
        readCredential() {
          assert.fail('credential was read before authorization');
        },
      }),
      { message: code },
    );
  }
  assert.equal(fixture.calls(), 0);
  assert.deepEqual(fs.readdirSync(fixture.directory), []);
});

test('even pinned records reject stale, cross-purpose, malformed or changed bindings', async (t) => {
  const changes = [
    { expiresAtMs: Date.now() - 5 },
    { expiresAtMs: Date.now() + 300_001 },
    { projectId: 'other-project' },
    { purpose: 'workphelo-openai-connectivity-once-v1' },
    { endpoint: endpoint + '/unapproved' },
    { model: 'wrong' },
    { contentSha256: '0'.repeat(64) },
    { envelopeSha256: '0'.repeat(64) },
    { hostSha256: 'missing' },
    { executionUid: 0 },
    { credentialAttestationRef: undefined },
    { credentialSha256: 'missing' },
    { unexpectedField: true },
  ];
  for (const change of changes) {
    const fixture = liveFixture(t, change);
    await assert.rejects(
      runDiagnostic('live', {
        ...fixture.options,
        readCredential() {
          assert.fail('credential was read from an invalid record');
        },
      }),
      { message: 'APPROVAL_INVALID' },
    );
    assert.equal(fixture.calls(), 0);
    assert.deepEqual(fs.readdirSync(fixture.directory), []);
  }
});

test('missing and substituted credentials fail without a claim or transport', async (t) => {
  const fixture = liveFixture(t);
  await assert.rejects(
    runDiagnostic('live', { ...fixture.options, readCredential: () => undefined }),
    { message: 'CREDENTIAL_REQUIRED' },
  );
  await assert.rejects(
    runDiagnostic('live', { ...fixture.options, readCredential: () => 'different-fixture-key' }),
    { message: 'CREDENTIAL_MISMATCH' },
  );
  assert.equal(fixture.calls(), 0);
  assert.deepEqual(fs.readdirSync(fixture.directory), []);
});

test('one synthetic authorized operation takes one receipt and calls the transport at most once', async (t) => {
  const f = liveFixture(t);
  const results = await Promise.allSettled([
    runDiagnostic('live', f.options),
    runDiagnostic('live', f.options),
  ]);
  const success = results.find(({ status }) => status === 'fulfilled').value;
  const duplicate = results.find(({ status }) => status === 'rejected').reason;
  assert.equal(duplicate.message, 'OPERATION_ALREADY_CONSUMED');
  assert.equal(f.calls(), 1);
  assert.equal(success.responseId, 'resp_fixture');
  assert.equal(success.requestId, 'req_fixture');
  assert.equal(success.networkAttempts, 1);
  assert.equal(success.envelopeSha256, envelopeSha256);
  assert.equal(success.requestBytes, 552);
  assert.equal(success.submission, 'RESPONSE_RECEIVED');
  assert.equal(success.httpSuccess, true);
  assert.equal(success.structuredOutputAccepted, true);
  assert.equal(success.exactAnswerAccepted, true);
  assert.deepEqual(success.usage, { status: 'reported', inputTokens: 123, outputTokens: 45 });
  assert.deepEqual(success.cost, { status: 'unknown' });
  assert.equal(fs.readdirSync(f.directory).length, 2);
  for (const filename of fs.readdirSync(f.directory)) {
    const text = fs.readFileSync(path.join(f.directory, filename), 'utf8');
    assert.equal(text.includes(fixtureKey), false);
    assert.equal(text.includes(input.answer), false);
  }
});

test('lost acknowledgement keeps the claim and exposes only a sanitized unknown outcome', async (t) => {
  const f = liveFixture(t);
  let attempts = 0;
  const options = {
    ...f.options,
    transport: () => {
      attempts++;
      return Promise.reject(new Error('lost response, secret was ' + fixtureKey));
    },
  };
  const result = await runDiagnostic('live', options);
  assert.equal(result.submission, 'UNKNOWN');
  assert.equal(result.httpStatus, null);
  assert.equal(result.error, 'UNAVAILABLE');
  assert.equal(result.networkAttempts, 1);
  assert.deepEqual(result.usage, { status: 'unknown' });
  assert.equal(JSON.stringify(result).includes(fixtureKey), false);
  assert.equal(fs.readdirSync(f.directory).length, 2);
  await assert.rejects(runDiagnostic('live', options), /OPERATION_ALREADY_CONSUMED/);
  assert.equal(attempts, 1);
});

test('the adapter deadline aborts a hanging request and the host claim stays consumed', async (t) => {
  const f = liveFixture(t, { expiresAtMs: Date.now() + 350 });
  let attempts = 0;
  const options = {
    ...f.options,
    transport: (_project, _url, init) => {
      attempts++;
      return new Promise((_resolve, reject) => {
        const wait = setTimeout(() => reject(new Error('fixture did not abort')), 1500);
        init.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(wait);
            reject(new Error('fixture aborted'));
          },
          { once: true },
        );
      });
    },
  };
  const result = await runDiagnostic('live', options);
  assert.equal(result.submission, 'UNKNOWN');
  assert.equal(result.error, 'DEADLINE_EXCEEDED');
  assert.equal(result.networkAttempts, 1);
  assert.equal(attempts, 1);
  assert.equal(fs.readdirSync(f.directory).length, 2);
  await assert.rejects(runDiagnostic('live', f.options), /APPROVAL_INVALID/);
  assert.equal(attempts, 1);
});

test('HTTP receipt, schema validation and exact acceptance are independent outcomes', async (t) => {
  const fixture = liveFixture(t);
  const wrong = await runDiagnostic('live', {
    ...fixture.options,
    transport: () => providerReply('A different answer.'),
  });
  assert.equal(wrong.httpSuccess, true);
  assert.equal(wrong.structuredOutputAccepted, true);
  assert.equal(wrong.exactAnswerAccepted, false);
  const malformedFixture = liveFixture(t);
  const malformed = await runDiagnostic('live', {
    ...malformedFixture.options,
    transport: () => providerReply(undefined, { output: [] }),
  });
  assert.equal(malformed.httpSuccess, true);
  assert.equal(malformed.structuredOutputAccepted, false);
  assert.equal(malformed.exactAnswerAccepted, false);
  assert.equal(malformed.error, 'INVALID_RESPONSE');
  assert.equal(malformed.submission, 'UNKNOWN');
  assert.deepEqual(malformed.usage, { status: 'unknown' });
  await assert.rejects(
    runDiagnostic('live', malformedFixture.options),
    /OPERATION_ALREADY_CONSUMED/,
  );
});

test('native transport rejects alternate destinations and writes one fixed request without following redirects', async () => {
  const init = {
    method: 'POST',
    body,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + fixtureKey, 'Content-Type': 'application/json' },
    signal: new AbortController().signal,
  };
  let connections = 0;
  function send(url, options, respond) {
    connections++;
    assert.equal(url, endpoint);
    assert.equal(options.agent, false);
    assert.equal(options.autoSelectFamily, false);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.headers['OpenAI-Project'], projectId);
    assert.equal(options.headers['Content-Length'], 552);
    assert.equal(options.headers.Connection, 'close');
    const request = new EventEmitter();
    request.end = (bytes) => {
      assert.equal(bytes, body);
      const response = Readable.from([]);
      response.statusCode = 307;
      response.headers = { location: 'https://elsewhere.test', 'content-length': '0' };
      respond(response);
    };
    return request;
  }
  assert.throws(
    () => requestOnce(projectId, 'https://elsewhere.test', init, send),
    /TRANSPORT_DENIED/,
  );
  assert.throws(
    () => requestOnce(projectId, endpoint, { ...init, body: 'altered' }, send),
    /TRANSPORT_DENIED/,
  );
  assert.throws(
    () =>
      requestOnce(
        projectId,
        endpoint,
        {
          ...init,
          headers: { ...init.headers, 'OpenAI-Project': 'proj_unapproved' },
        },
        send,
      ),
    /TRANSPORT_DENIED/,
  );
  assert.equal(connections, 0);
  const response = await requestOnce(projectId, endpoint, init, send);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), null);
  await response.body.cancel();
  assert.equal(connections, 1);
});

test('an admitted reset causes one native request and no retry', async () => {
  const init = {
    method: 'POST',
    body,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + fixtureKey, 'Content-Type': 'application/json' },
    signal: new AbortController().signal,
  };
  let connections = 0;
  await assert.rejects(
    requestOnce(projectId, endpoint, init, () => {
      connections++;
      const request = new EventEmitter();
      request.end = () => request.emit('error', new Error('reset ' + fixtureKey));
      return request;
    }),
    /^Error: UNAVAILABLE$/,
  );
  assert.equal(connections, 1);
});
