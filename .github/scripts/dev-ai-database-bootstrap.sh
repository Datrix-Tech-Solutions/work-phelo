#!/usr/bin/env bash
set -euo pipefail

bundle="$1"
project=workphelo-dev
image_for() {
  local service="$1" id require_off=true
  if [[ -f "$bundle/check-only" ]]; then require_off=false; fi
  id="$(docker ps -q --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$service")"
  [[ "$id" =~ ^[a-f0-9]{12,64}$ ]] || return 1
  docker exec "$id" node -e '
    const env=process.env;
    if (env.DEPLOY_ENV!=="dev" ||
        (process.argv[2]==="true" && process.argv[1]!=="auth-service" && env.AI_DEV_LIVE_PILOT_ENABLED!=="false")) {
      process.exit(1);
    }
  ' "$service" "$require_off" >/dev/null 2>&1 || return 1
  docker inspect --format '{{if eq .State.Health.Status "healthy"}}{{.Image}}{{end}}' "$id"
}

auth_image="$(image_for auth-service)"
ai_image="$(image_for ai-service)"
gateway_image="$(image_for api-gateway)"
for image in "$auth_image" "$ai_image" "$gateway_image"; do
  [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo 'DEV Auth, Gateway and AI must be healthy with the pilot off.' >&2; exit 1; }
done

isolated_run() {
  local flavor="$1" image="$2"
  shift 2
  docker run --rm --network workphelo-dev-network --cap-drop ALL --security-opt no-new-privileges \
    --mount "type=bind,source=$bundle/assets,target=/reviewed,readonly" \
    --env-file "$bundle/$flavor.env" \
    -e CHECKPOINT_DISABLE=1 -e PRISMA_HIDE_UPDATE_MESSAGE=1 \
    --entrypoint /bin/sh "$image" "$@"
}

if [[ -f "$bundle/check-only" ]]; then
  # The check is strictly read-only and may run with the existing pilot serving.
  [[ ! -f "$bundle/inspect-only" && ! -f "$bundle/retirement.env" ]]
  isolated_run migration "$auth_image" -c 'node /reviewed/dev-ai-db-migrator.cjs preflight'
  exit
fi

# The runtime fixture has the newly merged preflight. Never assume a deploy has adopted it.
isolated_run runtime "$ai_image" -c '
node - <<'"'"'NODE'"'"'
const { databaseTarget, routingIdentity } = require("/reviewed/dev-ai-shared-database-target.cjs");
const { createAiClient } = require("./dist/persistence/ai-database.service");
require.resolve("./dist/config/dev-shared-database-preflight.js");
const safeCodes = new Set([
  "P1000", "P1001", "P1002", "P1003", "P1010", "P1011", "P1013", "P1017",
  "P2010", "28000", "28P01", "3D000", "42501", "53300", "57P03"
]);
let stage = "configuration";
async function check() {
  const url = new URL(process.env.DATABASE_URL);
  if (routingIdentity(url).role !== "pilot_app" || url.searchParams.getAll("schema").length !== 1 ||
      url.searchParams.get("schema") !== "ai" ||
      [...url.searchParams.keys()].some(key => !["schema","sslmode","sslcert","sslaccept",
        "connection_limit","connect_timeout","pool_timeout","statement_cache_size","pgbouncer"].includes(key)) ||
      databaseTarget(url.toString()) !== process.env.DEV_AI_SHARED_DB_TARGET_SHA256) throw new Error();
  stage = "connection";
  const db = createAiClient(process.env.DATABASE_URL);
  try {
    const [row] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role`;
    stage = "server identity";
    if (row.role !== "pilot_app" || row.db !== decodeURIComponent(url.pathname.slice(1))) throw new Error();
  } finally {
    await db.$disconnect();
  }
}
check().catch(error => {
  const code = [error?.meta?.code, error?.errorCode, error?.code].find(value => safeCodes.has(value));
  console.error("Restricted DEV AI runtime check stopped at " + stage + " (" + (code ?? "unclassified") + ").");
  process.exitCode = 1;
});
NODE
' || exit 1

if [[ -f "$bundle/inspect-only" ]]; then
  echo "AI database inspection only; no migration or grant command executed."
elif [[ -f "$bundle/retirement.env" ]]; then
  isolated_run migration "$auth_image" -c 'node /reviewed/dev-ai-db-migrator.cjs verify'
else
  isolated_run migration "$auth_image" -c '
  set -e
  if ! node -e '"'"'if(require("/app/node_modules/prisma/package.json").version!=="5.22.0") process.exit(1)'"'"'; then
    echo "The deployed migration tool must be Prisma 5.22.0." >&2; exit 1
  fi
  node /reviewed/dev-ai-db-migrator.cjs check
  if ! node /app/node_modules/prisma/build/index.js migrate deploy --schema /reviewed/prisma/schema.prisma >/dev/null 2>&1; then
    echo "AI migrate deploy failed. Inspect migration history using the dedicated identity." >&2; exit 1
  fi
  if ! node /app/node_modules/prisma/build/index.js migrate status --schema /reviewed/prisma/schema.prisma >/dev/null 2>&1; then
    echo "AI migrate status could not verify the complete migration chain." >&2; exit 1
  fi
  node /reviewed/dev-ai-db-migrator.cjs grant
'
fi

verify_beta=true
if [[ -f "$bundle/inspect-only" ]]; then verify_beta=false; fi
isolated_run runtime "$ai_image" -c '
  node - "$1" <<'"'"'NODE'"'"'
const { verifyDevSharedDatabase } = require("./dist/config/dev-shared-database-preflight");
const { createAiClient } = require("./dist/persistence/ai-database.service");
async function run() {
  await verifyDevSharedDatabase(
    process.env.DATABASE_URL, process.env.DEV_AI_SHARED_DB_TARGET_SHA256,
    process.argv[2] === "true" ? true : undefined,
  );
  const db = createAiClient(process.env.DATABASE_URL);
  try {
    const [row] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return tx.$queryRaw`
        SELECT count(*) AS count, COALESCE(sum("costMicros"),0)::bigint AS held,
          COALESCE(max("policyRevision"),0) AS revision FROM ai."AiDevPilotAttempt"
      `;
    });
    console.log("Hosted AI ledger verified: attempts=" + row.count + " heldMicros=" + row.held + " highestRevision=" + row.revision);
  } finally {
    await db.$disconnect();
  }
}
run().catch(() => {
  console.error("Shared AI runtime grants or ledger verification failed.");
  process.exitCode = 1;
});
NODE
' verify-runtime "$verify_beta"

if [[ ! -f "$bundle/inspect-only" && -f "$bundle/retirement.env" ]]; then
  isolated_run retirement "$auth_image" -c 'node /reviewed/dev-ai-retire-migrator.cjs'
fi
