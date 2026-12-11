#!/usr/bin/env bash
set -euo pipefail

container() {
  docker ps -q --filter label=com.docker.compose.project=workphelo-dev \
    --filter "label=com.docker.compose.service=$1"
}

ai="$(container ai-service)"
gateway="$(container api-gateway)"
[[ "$ai" =~ ^[a-f0-9]{12,64}$ && "$gateway" =~ ^[a-f0-9]{12,64}$ ]]

# The non-elevated pilot identity is used only inside a read-only transaction.
# Never report any credential, raw driver error, operation key or message payload.
docker exec -i "$ai" node <<'AUDIT'
const conversationId = 'baa31dbe-8d4f-4f00-9284-d322b00536e0';
const tenantId = '9db48b60-2903-4475-ae2e-96f0ea378ac5';
const ownerUserId = '01040417-9ce6-4d12-ba63-174f4c05c8ac';

async function audit() {
  if (process.env.DEPLOY_ENV !== 'dev') throw new Error();
  const target = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !target.hostname.endsWith('.pooler.supabase.com') ||
      (target.port || '5432') !== '5432' || target.searchParams.get('schema') !== 'ai' ||
      !/^pilot_app\.[a-z0-9]{20}$/.test(decodeURIComponent(target.username))) throw new Error();
  const { PrismaClient } = require('./prisma/generated/client');
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try {
    const summary = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [identity] = await tx.$queryRaw`
        SELECT current_user = 'pilot_app' AS restricted,
               current_setting('transaction_read_only') = 'on' AS "readOnly"`;
      if (identity?.restricted !== true || identity.readOnly !== true) throw new Error();
      const messages = await tx.$queryRaw`
        SELECT role::text AS role, status::text AS status, sequence, "createdAt",
          (octet_length(ciphertext) > 0 AND octet_length(nonce) > 0 AND
            octet_length("authenticationTag") > 0) AS "encryptedPayloadPresent"
        FROM ai."AiConversationMessage"
        WHERE "conversationId" = ${conversationId}::uuid AND "tenantId" = ${tenantId}
          AND "ownerUserId" = ${ownerUserId}
        ORDER BY sequence LIMIT 101`;
      const attempts = await tx.$queryRaw`
        SELECT "policyRevision", "claimedAt", "inFlightUntil", "costMicros",
          ("completedAt" IS NOT NULL) AS "completedAtPresent",
          ("providerRequestId" IS NOT NULL) AS "providerRequestIdPresent",
          ("providerResponseId" IS NOT NULL) AS "providerResponseIdPresent",
          ("inputTokens" IS NOT NULL) AS "inputTokensPresent",
          ("outputTokens" IS NOT NULL) AS "outputTokensPresent"
        FROM ai."AiDevPilotAttempt" LIMIT 2`;
      const flag = (value) => {
        if (typeof value !== 'boolean') throw new Error();
        return value;
      };
      const number = (value) => {
        if (!Number.isSafeInteger(value) || value < 0) throw new Error();
        return value;
      };
      if (messages.length > 100 || attempts.length !== 1) throw new Error();
      const attempt = attempts[0];
      return {
        messages: messages.map((row) => {
          if (!['USER', 'ASSISTANT', 'DEMO_ASSISTANT'].includes(row.role) ||
              row.status !== 'STORED') throw new Error();
          return {
            role: row.role, status: row.status, sequence: number(row.sequence),
            createdAt: row.createdAt.toISOString(),
            encryptedPayloadPresent: flag(row.encryptedPayloadPresent),
          };
        }),
        attempt: {
          policyRevision: number(attempt.policyRevision),
          claimedAt: attempt.claimedAt.toISOString(),
          inFlightUntil: attempt.inFlightUntil.toISOString(),
          costMicros: number(attempt.costMicros),
          completedAtPresent: flag(attempt.completedAtPresent),
          providerRequestIdPresent: flag(attempt.providerRequestIdPresent),
          providerResponseIdPresent: flag(attempt.providerResponseIdPresent),
          inputTokensPresent: flag(attempt.inputTokensPresent),
          outputTokensPresent: flag(attempt.outputTokensPresent),
        },
      };
    }, { maxWait: 1500, timeout: 6000 });
    console.log('dev_ai_attempt_audit=' + JSON.stringify(summary));
  } finally {
    await db.$disconnect().catch(() => {});
  }
}
const timeout = setTimeout(() => process.exit(1), 12000);
audit().catch(() => {
  console.error('DEV AI attempt audit unavailable.');
  process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
AUDIT

# Logs are filtered inside a container. Print only fixed stage/status/duration fields.
for service in "$ai" "$gateway"; do
  docker logs --timestamps --since 8h --tail 3000 "$service" 2>&1 | docker exec -i "$ai" node -e '
    const readline = require("node:readline");
    const requestId = "0f36eaea-45ea-468c-8641-b3d51144016f";
    const stages = new Set(["gateway_admitted", "gateway_response_finished", "ai_claim_committed",
      "provider_submission_started", "provider_headers_received", "provider_attempt_finished"]);
    (async () => {
      for await (const line of readline.createInterface({ input: process.stdin })) {
        try {
          const index = line.indexOf("{");
          if (index < 0) continue;
          const item = JSON.parse(line.slice(index));
          if (stages.has(item.stage) && (item.requestId === requestId || /^[a-f0-9-]{36}$/.test(item.traceId)) &&
              Number.isSafeInteger(item.elapsedMs) && item.elapsedMs >= 0) {
            const at = new Date(line.split(" ", 1)[0]).toISOString();
            const status = Number.isInteger(item.status) && item.status >= 100 && item.status <= 599
              ? item.status : undefined;
            const outcome = ["completed", "UNKNOWN", "NOT_SUBMITTED"].includes(item.outcome)
              ? item.outcome : undefined;
            console.log("dev_ai_attempt_stage=" + JSON.stringify({ at, stage: item.stage, elapsedMs: item.elapsedMs, status, outcome }));
          }
          if (item.route === "/api/conversations/:conversationId" && item.method === "GET" &&
              [200, 499, 503, 504].includes(item.status) &&
              Number.isSafeInteger(item.durationMs) && item.durationMs >= 0) {
            const at = new Date(line.split(" ", 1)[0]).toISOString();
            console.log("dev_ai_detail_timing=" + JSON.stringify({ at, status: item.status, durationMs: item.durationMs }));
          }
        } catch {}
      }
    })().catch(() => { process.exitCode = 1; });
  '
done
