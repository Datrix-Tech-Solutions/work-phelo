'use strict';

const { execFileSync } = require('node:child_process');
const { createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { Readable } = require('node:stream');

const endpoint = 'https://api.openai.com/v1/responses';
const model = 'gpt-6-luna';
const productContentSha256 = '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163';
const productEnvelopeSha256 = 'd9be2789618163b9cf888aadf2e2b124aab2a33933eb9a4cbf8e9e2a9097a8c5';
const syntheticPurpose = 'workphelo-openai-synthetic-connectivity-once-v1';
const syntheticInput = Object.freeze({
  question: 'What is the connectivity check response?',
  answer: 'Connectivity check passed.',
});
const syntheticContentSha256 = 'd0917dc676fb53bb4744021da137ee451cd56608b8773bd63f5bc81d9cb50c33';
const syntheticEnvelopeSha256 = 'ab859f67ebee7d19ca0b3ba044e2da69d526970ae717e7da8221f0ef4a898932';
const timeoutMs = 8_000;
const maxOutputTokens = 128;
const maxRequestBytes = 2_048;
const maxResponseBytes = 16_384;
const operationPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const projectPattern = /^proj_[A-Za-z0-9_-]{1,100}$/;
const sha256Pattern = /^[a-f0-9]{64}$/;
const credentialPattern = /^[!-~]{1,512}$/;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Phase 9C dry-run build. No flag, environment setting or file can enable live mode.
const liveApprovalPin = null;
const approvalPath = '/etc/workphelo-openai-connectivity/approval.json';
const receiptDirectory = '/var/lib/workphelo-openai-connectivity';

const errorCodes = new Set([
  'CANCELLED',
  'DEADLINE_EXCEEDED',
  'INVALID_RESPONSE',
  'RATE_LIMITED',
  'UNAVAILABLE',
]);

class Refusal extends Error {}

function requireCondition(condition, code) {
  if (!condition) throw new Refusal(code);
}

function loadMergedAdapter(live) {
  const base = '../apps/ai-service/dist/inference/';
  const adapter = require(base + 'openai-responses.adapter.js');
  if (live) return adapter;
  const { PRODUCT_GUIDANCE_CATALOG: catalog } = require(base + 'demo-guidance.js');
  const { EXTERNAL_GUIDANCE_PURPOSE: purpose } = require(base + 'product-guidance-approvals.js');
  return { ...adapter, catalog, purpose };
}

function fixedFixture(adapter, live) {
  requireCondition(
    adapter.OPENAI_RESPONSES_ENDPOINT === endpoint && adapter.OPENAI_RESPONSES_MODEL === model,
    'FIXTURE_MISMATCH',
  );
  if (live) {
    const { question, answer } = syntheticInput;
    requireCondition(
      sha256(JSON.stringify([syntheticPurpose, question, answer])) === syntheticContentSha256,
      'FIXTURE_MISMATCH',
    );
    return serializeFixture(adapter, syntheticInput, syntheticEnvelopeSha256, 552);
  }

  return productDryRunFixture(adapter);
}

function productDryRunFixture(adapter) {
  const { catalog, purpose } = adapter;
  requireCondition(
    catalog.version === 'workphelo-product-guidance-v1' && purpose === 'external-product-guidance',
    'FIXTURE_MISMATCH',
  );
  const entries = catalog.entries.filter(({ id }) => id === 'getting-started');
  requireCondition(entries.length === 1, 'FIXTURE_MISMATCH');
  const [{ id, question, answer }] = entries;
  requireCondition(
    sha256(
      JSON.stringify([
        'workphelo.product-guidance.approval.v1',
        catalog.version,
        id,
        question,
        answer,
        purpose,
      ]),
    ) === productContentSha256,
    'FIXTURE_MISMATCH',
  );
  return serializeFixture(adapter, Object.freeze({ question, answer }), productEnvelopeSha256, 709);
}

function serializeFixture(adapter, input, envelopeSha256, expectedBytes) {
  const body = adapter.serializeOpenAiResponsesBody(input, maxOutputTokens);
  requireCondition(
    typeof body === 'string' &&
      Buffer.byteLength(body) === expectedBytes &&
      expectedBytes <= maxRequestBytes &&
      sha256(body) === envelopeSha256,
    'ENVELOPE_MISMATCH',
  );
  return { input, body, envelopeSha256 };
}

function isSha256(value) {
  return typeof value === 'string' && sha256Pattern.test(value);
}

function reviewedApproval(bytes, pin, now) {
  requireCondition(
    Buffer.isBuffer(bytes) && bytes.length <= 4096 && sha256(bytes) === pin,
    'APPROVAL_INVALID',
  );
  let approval;
  try {
    approval = JSON.parse(bytes);
  } catch {
    throw new Refusal('APPROVAL_INVALID');
  }
  const keys = [
    'purpose',
    'operationId',
    'projectId',
    'endpoint',
    'model',
    'contentSha256',
    'envelopeSha256',
    'hostSha256',
    'executionUid',
    'credentialSha256',
    'credentialAttestationRef',
    'notBeforeMs',
    'expiresAtMs',
  ];
  requireCondition(
    approval &&
      Object.getPrototypeOf(approval) === Object.prototype &&
      Object.keys(approval).length === keys.length &&
      keys.every((key) => Object.hasOwn(approval, key)) &&
      approval.purpose === syntheticPurpose &&
      typeof approval.operationId === 'string' &&
      operationPattern.test(approval.operationId) &&
      typeof approval.projectId === 'string' &&
      projectPattern.test(approval.projectId) &&
      approval.endpoint === endpoint &&
      approval.model === model &&
      approval.contentSha256 === syntheticContentSha256 &&
      approval.envelopeSha256 === syntheticEnvelopeSha256 &&
      isSha256(approval.hostSha256) &&
      Number.isSafeInteger(approval.executionUid) &&
      approval.executionUid > 0 &&
      isSha256(approval.credentialSha256) &&
      typeof approval.credentialAttestationRef === 'string' &&
      /^[!-~]{1,256}$/.test(approval.credentialAttestationRef) &&
      [approval.notBeforeMs, approval.expiresAtMs].every(Number.isSafeInteger) &&
      approval.notBeforeMs <= now &&
      now < approval.expiresAtMs &&
      approval.expiresAtMs - approval.notBeforeMs <= 300_000,
    'APPROVAL_INVALID',
  );
  return Object.freeze(approval);
}

function readMacIdentity() {
  requireCondition(
    process.platform === 'darwin' && process.getuid() === process.geteuid(),
    'EXECUTION_IDENTITY_INVALID',
  );
  let output;
  try {
    output = execFileSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
      encoding: 'utf8',
      env: {},
      timeout: 500,
      maxBuffer: 64 * 1024,
    });
  } catch {
    throw new Refusal('EXECUTION_IDENTITY_INVALID');
  }
  const matches = [
    ...output.matchAll(
      /^[ \t]*"IOPlatformUUID" = "([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})"[ \t]*$/gim,
    ),
  ];
  requireCondition(matches.length === 1, 'EXECUTION_IDENTITY_INVALID');
  return { hostSha256: sha256(matches[0][1].toLowerCase()), executionUid: process.getuid() };
}

function simulatedResponse(answer) {
  return Response.json(
    {
      object: 'response',
      id: 'resp_phase9c_fixture',
      model,
      status: 'completed',
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: JSON.stringify({ answer }), annotations: [] }],
        },
      ],
    },
    { headers: { 'x-request-id': 'req_phase9c_fixture' } },
  );
}

function writeExclusive(directory, name, record) {
  const fd = fs.openSync(
    path.join(directory, name),
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
    0o600,
  );
  try {
    fs.writeFileSync(fd, JSON.stringify(record) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const parent = fs.openSync(
    directory,
    fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW,
  );
  try {
    fs.fsyncSync(parent);
  } finally {
    fs.closeSync(parent);
  }
}

function attemptName(directory, approval) {
  const stat = fs.lstatSync(directory);
  requireCondition(
    stat.isDirectory() && stat.uid === approval.executionUid && (stat.mode & 0o777) === 0o700,
    'RECEIPT_DIRECTORY_UNSAFE',
  );
  const name = sha256(approval.operationId);
  try {
    writeExclusive(directory, name + '.claim.json', {
      operationId: approval.operationId,
      projectId: approval.projectId,
      envelopeSha256: approval.envelopeSha256,
      claimedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Refusal('OPERATION_ALREADY_CONSUMED');
    throw new Refusal('RECEIPT_UNAVAILABLE');
  }
  return name;
}

// No fetch agent, redirect handler, retry loop, proxy, or alternate endpoint.
function requestOnce(projectId, url, init, send) {
  requireCondition(
    url === endpoint &&
      init.method === 'POST' &&
      init.redirect === 'error' &&
      typeof init.body === 'string' &&
      sha256(init.body) === syntheticEnvelopeSha256 &&
      Buffer.byteLength(init.body) <= maxRequestBytes &&
      projectPattern.test(projectId) &&
      init.signal &&
      !init.signal.aborted,
    'TRANSPORT_DENIED',
  );
  const headers = new Headers(init.headers);
  requireCondition(
    [...headers].length === 2 &&
      /^Bearer [!-~]{1,512}$/.test(headers.get('authorization') ?? '') &&
      headers.get('content-type') === 'application/json',
    'TRANSPORT_DENIED',
  );
  return new Promise((resolve, reject) => {
    const outgoing = send(
      endpoint,
      {
        method: 'POST',
        agent: false,
        autoSelectFamily: false,
        family: 4,
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
        maxHeaderSize: 8192,
        signal: init.signal,
        headers: {
          Authorization: headers.get('authorization'),
          'OpenAI-Project': projectId,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(init.body),
          Connection: 'close',
        },
      },
      (incoming) => {
        try {
          const status = incoming.statusCode;
          requireCondition(
            Number.isInteger(status) && status >= 200 && status <= 599,
            'INVALID_RESPONSE',
          );
          const fields = new Headers();
          for (const name of ['content-type', 'content-length', 'x-request-id']) {
            if (typeof incoming.headers[name] === 'string')
              fields.set(name, incoming.headers[name]);
          }
          const noBody = [204, 205, 304].includes(status);
          if (noBody) incoming.resume();
          const stream = noBody
            ? null
            : Readable.toWeb(incoming, {
                strategy: { highWaterMark: maxResponseBytes, size: (chunk) => chunk.byteLength },
              });
          resolve(new Response(stream, { status, headers: fields }));
        } catch {
          incoming.destroy();
          reject(new Refusal('INVALID_RESPONSE'));
        }
      },
    );
    outgoing.once('error', () => reject(new Refusal('UNAVAILABLE')));
    outgoing.end(init.body);
  });
}

async function runDiagnostic(mode, options = {}) {
  requireCondition(mode === 'dry-run' || mode === 'live', 'UNSUPPORTED_ARGUMENTS');
  const live = mode === 'live';
  const startedAt = Date.now();
  if (live) requireCondition(isSha256(options.approvalPin), 'LIVE_AUTHORIZATION_UNAVAILABLE');
  const approval = live
    ? reviewedApproval(options.readApproval?.(), options.approvalPin, startedAt)
    : undefined;
  const adapter = options.adapter ?? loadMergedAdapter(live);
  const fixture = fixedFixture(adapter, live);
  const deadlineAtMs = Math.min(startedAt + timeoutMs, approval?.expiresAtMs ?? Infinity);
  if (live) {
    const identity = options.readIdentity?.();
    requireCondition(
      identity?.hostSha256 === approval.hostSha256 &&
        identity.executionUid === approval.executionUid,
      'EXECUTION_IDENTITY_INVALID',
    );
    requireCondition(typeof options.transport === 'function', 'TRANSPORT_DENIED');
    requireCondition(Date.now() < deadlineAtMs, 'APPROVAL_INVALID');
  }

  const key = live ? options.readCredential?.() : 'phase9c-fixture-marker';
  requireCondition(typeof key === 'string' && credentialPattern.test(key), 'CREDENTIAL_REQUIRED');
  // The private attestation ties this fingerprint to the approved project. The digest alone
  // cannot establish where OpenAI issued the key.
  if (live)
    requireCondition(
      timingSafeEqual(
        Buffer.from(sha256(key), 'hex'),
        Buffer.from(approval.credentialSha256, 'hex'),
      ),
      'CREDENTIAL_MISMATCH',
    );

  const directory = options.receiptDirectory ?? receiptDirectory;
  const receipt = live ? attemptName(directory, approval) : undefined;

  let httpStatus = null;
  let invoked = false;
  const ids = {};
  const provider = adapter.createOpenAiResponsesAdapter(
    {
      apiKey: key,
      approvedInput: fixture.input,
      approvedEnvelopeSha256: fixture.envelopeSha256,
      maxOutputTokens,
      maxInputTokens: 2_048,
      maxRequestBytes,
      maxResponseBytes,
      recordIdentifiers(value) {
        const { responseId, requestId } = value;
        if (
          typeof responseId === 'string' &&
          /^resp_[A-Za-z0-9_-]{1,120}$/.test(responseId) &&
          !responseId.includes(key)
        )
          ids.responseId = responseId;
        if (
          typeof requestId === 'string' &&
          /^req_[A-Za-z0-9_-]{1,120}$/.test(requestId) &&
          !requestId.includes(key)
        )
          ids.requestId = requestId;
      },
    },
    async (url, init) => {
      requireCondition(
        !invoked &&
          url === endpoint &&
          init?.method === 'POST' &&
          init.body === fixture.body &&
          init.redirect === 'error' &&
          init.signal &&
          !init.signal.aborted &&
          Date.now() < deadlineAtMs,
        'TRANSPORT_DENIED',
      );
      if (live) {
        const now = Date.now();
        requireCondition(now >= approval.notBeforeMs && now < deadlineAtMs, 'APPROVAL_INVALID');
      }
      invoked = true;
      const response = live
        ? await options.transport(approval.projectId, url, init)
        : await (options.simulate ?? simulatedResponse)(fixture.input.answer);
      if (Number.isInteger(response.status) && response.status >= 200 && response.status <= 599)
        httpStatus = response.status;
      return response;
    },
  );

  const remaining = deadlineAtMs - Date.now();
  const result =
    remaining > 0
      ? await provider.submit({
          input: fixture.input,
          model,
          maxOutputTokens,
          deadlineAtMs,
          signal: new AbortController().signal,
        })
      : { status: 'failed', code: 'DEADLINE_EXCEEDED' };
  const structuredOutputAccepted = result.status === 'completed';
  const evidence = {
    mode,
    model,
    endpoint,
    envelopeSha256: fixture.envelopeSha256,
    requestBytes: Buffer.byteLength(fixture.body),
    ...(approval ? { operationId: approval.operationId } : {}),
    networkAttempts: live && invoked ? 1 : 0,
    httpStatus,
    httpSuccess: httpStatus === null ? null : httpStatus >= 200 && httpStatus < 300,
    structuredOutputAccepted,
    exactAnswerAccepted:
      structuredOutputAccepted && result.text === JSON.stringify({ answer: fixture.input.answer }),
    submission: !live
      ? 'SIMULATED'
      : structuredOutputAccepted
        ? 'RESPONSE_RECEIVED'
        : invoked
          ? 'UNKNOWN'
          : 'NOT_SUBMITTED',
    usage: structuredOutputAccepted ? result.usage : { status: 'unknown' },
    cost: { status: 'unknown' },
    ...(structuredOutputAccepted
      ? {}
      : { error: errorCodes.has(result.code) ? result.code : 'UNAVAILABLE' }),
    ...ids,
  };
  if (receipt) {
    try {
      writeExclusive(directory, receipt + '.result.json', evidence);
    } catch {
      return { ...evidence, receiptError: 'RESULT_RECEIPT_UNAVAILABLE' };
    }
  }
  return evidence;
}

async function main() {
  const args = process.argv.slice(2);
  requireCondition(
    args.length === 0 || (args.length === 1 && ['--dry-run', '--live'].includes(args[0])),
    'UNSUPPORTED_ARGUMENTS',
  );
  const mode = args[0] === '--live' ? 'live' : 'dry-run';
  // Reject before reading any external file, environment credential, or receipt data.
  if (mode === 'live') requireCondition(liveApprovalPin !== null, 'LIVE_AUTHORIZATION_UNAVAILABLE');
  const evidence = await runDiagnostic(mode, {
    approvalPin: liveApprovalPin,
    readApproval: () => {
      const fd = fs.openSync(
        approvalPath,
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
      );
      try {
        const stat = fs.fstatSync(fd);
        requireCondition(
          stat.isFile() &&
            stat.uid === 0 &&
            !(stat.mode & 0o222) &&
            stat.size > 0 &&
            stat.size <= 4096,
          'APPROVAL_INVALID',
        );
        return fs.readFileSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    },
    readIdentity: readMacIdentity,
    readCredential: () => process.env.WORKPHELO_OPENAI_DIAGNOSTIC_API_KEY,
    transport: (projectId, url, init) => requestOnce(projectId, url, init, https.request),
  });
  process.stdout.write(JSON.stringify(evidence) + '\n');
  if (!evidence.exactAnswerAccepted || evidence.receiptError) process.exitCode = 1;
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      JSON.stringify({
        status: 'denied',
        error: error instanceof Refusal ? error.message : 'DIAGNOSTIC_UNAVAILABLE',
      }) + '\n',
    );
    process.exitCode = 1;
  });

module.exports = { runDiagnostic, requestOnce };
