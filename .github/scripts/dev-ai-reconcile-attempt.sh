#!/usr/bin/env bash
set -euo pipefail

ai="$(docker ps -q --filter label=com.docker.compose.project=workphelo-dev \
  --filter label=com.docker.compose.service=ai-service)"
[[ "$ai" =~ ^[a-f0-9]{12,64}$ ]]

docker exec -i "$ai" node <<'AUDIT'
const { createHash } = require('node:crypto');
const tenantId = '9db48b60-2903-4475-ae2e-96f0ea378ac5';
const ownerUserId = '01040417-9ce6-4d12-ba63-174f4c05c8ac';

async function reconcile() {
  if (process.env.DEPLOY_ENV !== 'dev') throw new Error();
  const target = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !target.hostname.endsWith('.pooler.supabase.com') ||
      (target.port || '5432') !== '5432' || target.searchParams.get('schema') !== 'ai' ||
      !/^pilot_app\.[a-z0-9]{20}$/.test(decodeURIComponent(target.username))) throw new Error();
  const { PrismaClient } = require('./prisma/generated/client');
  const { appendReceiptLockScope } = require('./dist/persistence/retention-policy');
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try {
    const summary = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [identity] = await tx.$queryRaw`
        SELECT current_user = 'pilot_app' AS restricted,
               current_setting('transaction_read_only') = 'on' AS "readOnly"`;
      if (identity?.restricted !== true || identity.readOnly !== true) throw new Error();

      const attempts = await tx.$queryRaw`
        SELECT "operationId", "policyRevision", "costMicros", "claimedAt", "completedAt",
               "providerRequestId", "providerResponseId", "inputTokens", "outputTokens"
          FROM ai."AiDevPilotAttempt" ORDER BY "claimedAt", "operationId" LIMIT 3`;
      if (attempts.length !== 2) throw new Error();
      const [original, complete] = attempts;
      if (original.policyRevision !== 1 || original.completedAt !== null ||
          complete.policyRevision !== 3 || !complete.completedAt) throw new Error();

      const candidates = await tx.$queryRaw`
        SELECT "idempotencyKey", "resultConversationId", "resultMessageId"
        FROM ai."AiSubmissionReceipt" WHERE "tenantId" = ${tenantId}
          AND "ownerUserId" = ${ownerUserId} AND operation = 'APPEND_MESSAGE'
          AND outcome = 'STORED' AND "createdAt" = ${complete.completedAt} LIMIT 3`;
      const matches = candidates.filter((receipt) => createHash('sha256')
        .update(appendReceiptLockScope(tenantId, ownerUserId, receipt.idempotencyKey))
        .digest('hex') === complete.operationId);
      if (matches.length !== 1) throw new Error();
      const receipt = matches[0];
      const rows = await tx.$queryRaw`
        SELECT m.role::text AS role, m.status::text AS status, m.sequence,
          (octet_length(m.ciphertext) > 0 AND octet_length(m.nonce) = 12 AND
            octet_length(m."authenticationTag") = 16) AS encrypted
        FROM ai."AiConversationMessage" m
        JOIN ai."AiConversationMessage" submitted ON submitted.id = ${receipt.resultMessageId}::uuid
          AND submitted."conversationId" = m."conversationId"
          AND submitted."tenantId" = m."tenantId" AND submitted."ownerUserId" = m."ownerUserId"
        WHERE m."conversationId" = ${receipt.resultConversationId}::uuid
          AND m."tenantId" = ${tenantId} AND m."ownerUserId" = ${ownerUserId}
          AND m.sequence IN (submitted.sequence, submitted.sequence + 1)
        ORDER BY m.sequence`;
      if (rows.length !== 2 || rows[0].role !== 'USER' || rows[1].role !== 'ASSISTANT' ||
          !rows.every((row) => row.status === 'STORED' && row.encrypted === true) ||
          !/^[a-f0-9-]{36}$/.test(receipt.resultConversationId)) throw new Error();

      const number = (value) => {
        if (!Number.isSafeInteger(value) || value < 0) throw new Error();
        return value;
      };
      const providerId = (value, pattern) =>
        typeof value === 'string' && pattern.test(value) ? value : null;
      return {
        conversationId: receipt.resultConversationId,
        messageRoles: ['USER', 'ASSISTANT'],
        storedEncryptedPair: true,
        originalHeldMicros: number(original.costMicros),
        successfulHeldMicros: number(complete.costMicros),
        claimedAt: complete.claimedAt.toISOString(),
        completedAt: complete.completedAt.toISOString(),
        providerRequestId: providerId(complete.providerRequestId, /^req_[A-Za-z0-9_-]{1,120}$/),
        providerResponseId: providerId(complete.providerResponseId, /^resp_[A-Za-z0-9_-]{1,120}$/),
        inputTokens: complete.inputTokens === null ? null : number(complete.inputTokens),
        outputTokens: complete.outputTokens === null ? null : number(complete.outputTokens),
      };
    }, { isolationLevel: 'RepeatableRead', maxWait: 1500, timeout: 6500 });
    console.log('dev_ai_provider_reconciliation=' + JSON.stringify(summary));
  } finally {
    await db.$disconnect().catch(() => {});
  }
}
const timeout = setTimeout(() => process.exit(1), 12000);
reconcile().catch(() => {
  console.error('DEV AI provider reconciliation unavailable.');
  process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
AUDIT
