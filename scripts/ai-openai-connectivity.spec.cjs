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
const {
  PRODUCT_GUIDANCE_CATALOG: catalog,
} = require('../apps/ai-service/dist/inference/demo-guidance.js');
const {
  EXTERNAL_GUIDANCE_PURPOSE: purpose,
} = require('../apps/ai-service/dist/inference/product-guidance-approvals.js');

const endpoint = adapter.OPENAI_RESPONSES_ENDPOINT;
const model = adapter.OPENAI_RESPONSES_MODEL;
const input = catalog.entries.find((entry) => entry.id === 'getting-started');
const body = adapter.serializeOpenAiResponsesBody(input, 128);
const contentSha256 = '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163';
const sha = (value) => createHash('sha256').update(value).digest('hex');
const fixtureKey = 'fixture-key-must-not-appear';
const projectId = 'proj_fixture';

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
      purpose: 'workphelo-openai-connectivity-once-v1',
      operationId: 'fixture-one-operation',
      projectId,
      endpoint,
      model,
      contentSha256,
      envelopeSha256: sha(body),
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
    adapter: {
      ...adapter,
      catalog,
      purpose,
      authorizeGuidance: () => ({
        binding: { catalogVersion: catalog.version, entryId: input.id, purpose, contentSha256 },
        input,
        expiresAtMs: now + 30_000,
      }),
    },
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
  return { directory, options, calls: () => calls };
}

test('default CLI dry run exercises the merged adapter without touching network or receipts', async () => {
  const evidence = await runDiagnostic('dry-run', {
    readCredential() {
      assert.fail('dry-run read credential');
    },
    readApproval() {
      assert.fail('dry-run read approval');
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

test('untrusted approvals, pending disclosure, missing credentials and altered routes fail before any claim', async (t) => {
  const f = liveFixture(t);
  await assert.rejects(
    runDiagnostic('live', {
      ...f.options,
      approvalPin: null,
      readApproval() {
        assert.fail('untrusted approval read');
      },
    }),
    /LIVE_AUTHORIZATION_UNAVAILABLE/,
  );
  await assert.rejects(
    runDiagnostic('live', { ...f.options, approvalPin: '0'.repeat(64) }),
    /APPROVAL_INVALID/,
  );
  await assert.rejects(
    runDiagnostic('live', { ...f.options, readCredential: () => undefined }),
    /CREDENTIAL_REQUIRED/,
  );
  await assert.rejects(
    runDiagnostic('live', {
      ...f.options,
      adapter: { ...f.options.adapter, authorizeGuidance: () => undefined },
    }),
    /DISCLOSURE_NOT_APPROVED/,
  );
  const wrong = liveFixture(t, { endpoint: endpoint + '/unapproved' });
  await assert.rejects(runDiagnostic('live', wrong.options), /APPROVAL_INVALID/);
  const expired = liveFixture(t, { expiresAtMs: Date.now() - 5 });
  await assert.rejects(runDiagnostic('live', expired.options), /APPROVAL_INVALID/);
  const oversized = {
    ...f.options,
    adapter: { ...f.options.adapter, serializeOpenAiResponsesBody: () => 'a'.repeat(2049) },
  };
  await assert.rejects(runDiagnostic('live', oversized), /ENVELOPE_MISMATCH/);
  const wrongModel = {
    ...f.options,
    adapter: { ...f.options.adapter, OPENAI_RESPONSES_MODEL: 'wrong' },
  };
  await assert.rejects(runDiagnostic('live', wrongModel), /FIXTURE_MISMATCH/);
  assert.equal(f.calls() + wrong.calls() + expired.calls(), 0);
  assert.deepEqual(fs.readdirSync(f.directory), []);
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
});

test('HTTP receipt, schema validation and exact acceptance are independent outcomes', async () => {
  const wrong = await runDiagnostic('dry-run', {
    simulate: () => providerReply('A different answer.'),
  });
  assert.equal(wrong.httpSuccess, true);
  assert.equal(wrong.structuredOutputAccepted, true);
  assert.equal(wrong.exactAnswerAccepted, false);
  const malformed = await runDiagnostic('dry-run', {
    simulate: () => providerReply(undefined, { output: [] }),
  });
  assert.equal(malformed.httpSuccess, true);
  assert.equal(malformed.structuredOutputAccepted, false);
  assert.equal(malformed.exactAnswerAccepted, false);
  assert.equal(malformed.error, 'INVALID_RESPONSE');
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
    assert.equal(options.headers['Content-Length'], 709);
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
