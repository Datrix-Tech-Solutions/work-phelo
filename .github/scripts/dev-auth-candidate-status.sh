#!/usr/bin/env bash
set +x
set -euo pipefail

# Supplied by the dispatch-only DEV inventory over pinned SSH. These are
# image identifiers, never command fragments or connection details.
[[ "$AUTH_CANDIDATE_SHA" =~ ^[a-f0-9]{40}$ ]] || exit 1
[[ "$AUTH_CANDIDATE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
repo=ghcr.io/datrix-tech-solutions/work-phelo/auth-service
tag="$repo:$AUTH_CANDIDATE_SHA"
reference="$repo@$AUTH_CANDIDATE_DIGEST"
deploy_path=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo
network=workphelo-dev-network

echo 'auth_status_target=staged-candidate'
if [[ "$(read_env_value "$deploy_path/.compose.dev.env" AUTH_SERVICE_IMAGE 2>/dev/null || true)" != "$tag" ]]; then
  echo 'auth_candidate_status=NOT_VERIFIED reason=staged-image-mismatch'
  exit 0
fi
tag_id=$(docker image inspect --format '{{.Id}}' "$tag" 2>/dev/null) || tag_id=''
pin_id=$(docker image inspect --format '{{.Id}}' "$reference" 2>/dev/null) || pin_id=''
if [[ ! "$pin_id" =~ ^sha256:[a-f0-9]{64}$ || "$tag_id" != "$pin_id" ]]; then
  echo 'auth_candidate_status=NOT_VERIFIED reason=local-digest-mismatch'
  exit 0
fi
echo 'auth_candidate_stage=image-identity result=PASS'
if [[ "$(docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$network" 2>/dev/null || true)" != workphelo-dev ]]; then
  echo 'auth_candidate_status=NOT_VERIFIED reason=dev-network-unverified'
  exit 0
fi
DATABASE_URL=$(read_env_value "$deploy_path/apps/auth-service/.env.dev" DATABASE_URL 2>/dev/null) || DATABASE_URL=''
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) echo 'auth_candidate_status=NOT_VERIFIED reason=staged-database-url-unavailable'; exit 0 ;;
esac
export DATABASE_URL

# Compare secrets in memory on the DEV host with a fresh key. Neither the
# connection strings nor their keyed digests appear in the inventory.
compare_running_database_url() {
  local id key running staged
  id=$(timeout 5s docker ps --no-trunc --format '{{.ID}}' \
    --filter label=com.docker.compose.project=workphelo-dev \
    --filter label=com.docker.compose.service=auth-service 2>/dev/null) || return 1
  [[ "$id" =~ ^[a-f0-9]{64}$ ]] || return 1
  key=$(openssl rand -hex 32 2>/dev/null) || return 1
  [[ "$key" =~ ^[a-f0-9]{64}$ ]] || return 1
  running=$(timeout 5s docker exec "$id" node -e '
    const url = process.env.DATABASE_URL;
    if (!url) process.exit(1);
    process.stdout.write(require("node:crypto").createHmac("sha256", process.argv[1]).update(url).digest("hex"));
  ' "$key" 2>/dev/null) || return 1
  staged=$(printf '%s' "$DATABASE_URL" | openssl dgst -sha256 -hmac "$key" 2>/dev/null) || return 1
  staged=${staged##* }
  [[ "$running" =~ ^[a-f0-9]{64}$ && "$staged" =~ ^[a-f0-9]{64}$ ]] || return 1
  if [[ "$running" == "$staged" ]]; then
    echo 'auth_candidate_database_url=MATCH'
  else
    echo 'auth_candidate_database_url=DIFFERENT'
  fi
}
compare_running_database_url || echo 'auth_candidate_database_url=NOT_VERIFIED'

printf 'auth_candidate_revision=%s\nauth_candidate_digest=%s\n' "$AUTH_CANDIDATE_SHA" "$AUTH_CANDIDATE_DIGEST"

# The pinned image runs a fixed POSIX shell probe. Only this shell can emit
# stage markers. Subprocess output stays in memory inside the container.
worker_body=$(cat <<'WORKER'
echo 'auth_candidate_stage=container-process result=PASS'
fail() {
  printf 'auth_candidate_failure=%s\n' "$1"
  exit "$2"
}

directory=$(pwd -P 2>/dev/null) || fail working-directory-mismatch 1
[ "$directory" = /app/apps/auth-service ] || fail working-directory-mismatch 1
echo 'auth_candidate_stage=working-directory result=PASS'

command -v node >/dev/null 2>&1 || fail missing-executable-or-file 127
node -e 'if (process.versions.node.split(".")[0] !== "24") process.exit(1)' >/dev/null 2>&1 ||
  fail runtime-initialization-failed "$?"
echo 'auth_candidate_stage=node-runtime result=PASS'

cli=
for package in /app/apps/auth-service/node_modules/prisma /app/node_modules/prisma; do
  if [ -r "$package/build/index.js" ] && [ -r "$package/package.json" ]; then
    cli="$package/build/index.js"
    break
  fi
done
schema=/app/apps/auth-service/prisma/schema.prisma
[ -n "$cli" ] && [ -r "$schema" ] && [ -d /app/apps/auth-service/prisma/migrations ] ||
  fail missing-executable-or-file 127
version=$(node -p 'require(process.argv[1]).version' "$package/package.json" 2>/dev/null) ||
  fail prisma-cli-initialization-failed "$?"
[ "$version" = 5.22.0 ] || fail packaged-prisma-version-mismatch 1
echo 'auth_candidate_stage=packaged-cli result=PASS'

# Load the status subcommand without giving its help process a DB URL.
if (unset DATABASE_URL; node "$cli" migrate status --help) >/dev/null 2>&1; then
  echo 'auth_candidate_stage=prisma-initialization result=PASS'
else
  fail prisma-cli-initialization-failed "$?"
fi

echo 'auth_candidate_stage=migrate-status result=ENTERED'
status=0
output=$(node "$cli" migrate status --schema "$schema" 2>&1) || status=$?
if [ "$status" -ne 0 ]; then echo 'auth_candidate_stage=migrate-status result=FAIL'; fi
if [ "$status" -ne 0 ] || [ "${AUTH_MIGRATION_INVENTORY:-false}" = true ]; then
  # A separate query can distinguish basic connectivity, permissions, and
  # migration ledger state from a failure in Prisma's schema engine.
  timeout 8s node 2>/dev/null <<'DB_EVIDENCE' || echo 'auth_candidate_db_connection=NOT_VERIFIED'
const { readFileSync, readdirSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { PrismaClient } = require('/app/apps/auth-service/prisma/generated/client');
const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
const emit = (key, value) => console.log('auth_candidate_db_' + key + '=' + value);
let stage = 'connection';
async function inspect() {
  const local = new Set(readdirSync('prisma/migrations', { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name));
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [facts] = await tx.$queryRaw`
      SELECT current_setting('transaction_read_only') = 'on' AS read_only,
             current_schema() = 'w_auth' AS expected_schema,
             EXISTS (
               SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'w_auth'
             ) AS schema_exists,
             to_regclass('w_auth._prisma_migrations') IS NOT NULL AS history_exists
    `;
    if (!facts?.read_only) { emit('read_only', 'NOT_VERIFIED'); return; }
    emit('connection', 'PASS');
    emit('read_only', 'PASS');
    if (!facts.schema_exists) { emit('schema', 'MISSING'); return; }
    emit('schema', facts.expected_schema ? 'EXPECTED' : 'DIFFERENT');
    const detailed = process.env.AUTH_MIGRATION_INVENTORY === 'true';
    if (detailed) {
      const objects = await tx.$queryRaw`
        WITH expected(key, name, kind) AS (
          VALUES ('report', 'AnalyticsReport', 'r'),
                 ('primary_key', 'AnalyticsReport_pkey', 'i'),
                 ('tenant_name', 'AnalyticsReport_tenantId_name_key', 'i'),
                 ('tenant_updated', 'AnalyticsReport_tenantId_updatedAt_idx', 'i')
        )
        SELECT expected.key,
          CASE WHEN c.oid IS NULL THEN 'ABSENT'
               WHEN c.relkind::text <> expected.kind THEN 'CONFLICT'
               WHEN expected.kind = 'i' AND (
                 idx.indrelid IS DISTINCT FROM to_regclass('w_auth."AnalyticsReport"')
                 OR NOT COALESCE(idx.indisvalid AND idx.indisready, false)
               ) THEN 'CONFLICT'
               ELSE 'PRESENT' END AS state
        FROM expected
        LEFT JOIN pg_catalog.pg_namespace ns ON ns.nspname = 'w_auth'
        LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = ns.oid AND c.relname = expected.name
        LEFT JOIN pg_catalog.pg_index idx ON idx.indexrelid = c.oid
      `;
      for (const { key, state } of objects) console.log('auth_inventory_analytics_' + key + '=' + state);
    }
    if (!facts.history_exists) { emit('history', 'MISSING'); return; }
    stage = 'history';
    const rows = await tx.$queryRaw`
      SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
             rolled_back_at IS NOT NULL AS rolled_back
      FROM "w_auth"."_prisma_migrations"
      ORDER BY started_at, id
      LIMIT 1001
    `;
    if (rows.length > 1000) { emit('history', 'NOT_VERIFIED'); return; }
    const applied = new Set(rows.filter((row) => row.finished && !row.rolled_back)
      .map((row) => row.migration_name));
    if (rows.some((row) => !row.finished && !row.rolled_back)) emit('history', 'INCOMPLETE');
    else if ([...applied].some((name) => !local.has(name))) emit('history', 'DIVERGENT');
    else if ([...local].some((name) => !applied.has(name))) emit('history', 'PENDING');
    else emit('history', 'NAMES_MATCH');
    if (!detailed) return;

    const validName = /^[0-9]{14}_[a-zA-Z0-9_-]{1,100}$/;
    const validChecksum = /^[a-f0-9]{64}$/;
    if ([...local].some((name) => !validName.test(name)) ||
        rows.some((row) => !validName.test(row.migration_name) || !validChecksum.test(row.checksum))) {
      console.log('auth_inventory_detail=NOT_VERIFIED');
      return;
    }

    for (const [index, name] of [...local].sort().entries()) {
      const file = readFileSync('prisma/migrations/' + name + '/migration.sql');
      const hash = (value) => createHash('sha256').update(value).digest('hex');
      const checksum = hash(file);
      const lf = file.toString('utf8').replace(/\r\n/g, '\n');
      const equivalent = new Set([checksum, hash(lf), hash(lf.replace(/\n/g, '\r\n'))]);
      const attempts = rows.filter((row) => row.migration_name === name);
      const completed = attempts.filter((row) => row.finished && !row.rolled_back);
      const status = attempts.some((row) => !row.finished && !row.rolled_back) ? 'INCOMPLETE'
        : completed.length > 1 ? 'DUPLICATE'
        : completed.some((row) => !equivalent.has(row.checksum)) ? 'CHECKSUM_MISMATCH'
        : completed.length === 1 ? 'APPLIED'
        : 'PENDING';
      console.log('auth_inventory_package order=' + (index + 1) + ' name=' + name +
        ' status=' + status + ' checksum=' + checksum);
    }
    for (const [index, row] of rows.entries()) {
      const state = row.rolled_back ? 'ROLLED_BACK' : row.finished ? 'APPLIED' : 'INCOMPLETE';
      console.log('auth_inventory_ledger order=' + (index + 1) + ' name=' + row.migration_name +
        ' status=' + state + ' package=' + (local.has(row.migration_name) ? 'PRESENT' : 'ABSENT') +
        ' checksum=' + row.checksum);
    }
    console.log('auth_inventory_detail=COMPLETE');
  }, { maxWait: 1500, timeout: 3500 });
}
inspect().catch((error) => {
  const code = error.meta?.code || error.errorCode || error.code;
  const category = ['P1000', '28P01', '28000'].includes(code) ? 'AUTHENTICATION'
    : ['P1001', 'P1002', 'P1011', 'P1017'].includes(code) ? 'CONNECTIVITY_OR_TLS'
    : ['P1010', '42501'].includes(code) ? 'PERMISSION'
    : 'NOT_VERIFIED';
  emit(stage, category);
}).finally(() => db.$disconnect().catch(() => {}));
DB_EVIDENCE
fi
if [ "$status" -ne 0 ]; then
  fail "$(migration_status_category "$status" "$output")" "$status"
fi
echo 'auth_candidate_stage=migrate-status result=PASS'
WORKER
)
worker="$(declare -f migration_status_category)"$'\n'"$worker_body"

final_failure() {
  printf 'auth_candidate_status=FAIL exit=%d category=%s\n' "$1" "$2"
  # A zero from Docker without the required markers is a protocol failure.
  if (( $1 == 0 )); then exit 1; fi
  exit "$1"
}

# Separate Docker creation from attach so a confirmed creation is visible
# even if no process ever starts. Only remove the container we created.
if container=$(timeout 12s docker create --pull never --network "$network" \
  --env DATABASE_URL --env NODE_ENV=production --env CHECKPOINT_DISABLE=1 \
  --env PRISMA_HIDE_UPDATE_MESSAGE=1 --env "AUTH_MIGRATION_INVENTORY=${AUTH_MIGRATION_INVENTORY:-false}" --entrypoint sh "$reference" -c "$worker" 2>/dev/null); then
  if [[ ! "$container" =~ ^[a-f0-9]{64}$ ]]; then
    final_failure 0 unclassified
  fi
else
  status=$?
  category=container-creation-failed
  if [[ "$(migration_status_category "$status" '')" == timed-out-or-terminated ]]; then
    category=timed-out-or-terminated
  fi
  final_failure "$status" "$category"
fi
unset DATABASE_URL
trap 'timeout 8s docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
echo 'auth_candidate_stage=container-creation result=PASS'

status=0
output=$(timeout 42s docker start --attach "$container" 2>&1) || status=$?
# Even Docker output is untrusted here. Print only exact markers. Require the
# full ordered PASS chain and successful attach exit before declaring success.
category=unclassified
stages=(container-process working-directory node-runtime packaged-cli prisma-initialization migrate-status)
stage_index=0
entered=false
while IFS= read -r line; do
  case "$line" in
    'auth_candidate_stage=migrate-status result=ENTERED')
      if (( stage_index == 5 )) && [[ "$entered" == false ]]; then
        entered=true
        printf '%s\n' "$line"
      fi ;;
    'auth_candidate_stage=migrate-status result=FAIL')
      if [[ "$entered" == true ]] && (( stage_index == 5 )); then printf '%s\n' "$line"; fi ;;
    'auth_candidate_stage='*' result=PASS')
      if (( stage_index < ${#stages[@]} )) &&
        [[ "$line" == "auth_candidate_stage=${stages[stage_index]} result=PASS" ]] &&
        { (( stage_index != 5 )) || [[ "$entered" == true ]]; }; then
        stage_index=$((stage_index + 1))
        printf '%s\n' "$line"
      fi ;;
    auth_inventory_*)
      if [[ "${AUTH_MIGRATION_INVENTORY:-false}" == true ]] && (( stage_index == 5 )) &&
        [[ "$entered" == true ]] &&
        [[ "$line" =~ ^auth_inventory_(detail=(COMPLETE|NOT_VERIFIED)|analytics_(report|primary_key|tenant_name|tenant_updated)=(PRESENT|ABSENT|CONFLICT)|package\ order=[0-9]{1,4}\ name=[0-9]{14}_[a-zA-Z0-9_-]{1,100}\ status=(INCOMPLETE|DUPLICATE|CHECKSUM_MISMATCH|APPLIED|PENDING)\ checksum=[a-f0-9]{64}|ledger\ order=[0-9]{1,4}\ name=[0-9]{14}_[a-zA-Z0-9_-]{1,100}\ status=(ROLLED_BACK|APPLIED|INCOMPLETE)\ package=(PRESENT|ABSENT)\ checksum=[a-f0-9]{64})$ ]]; then
        printf '%s\n' "$line"
      fi ;;
    auth_candidate_db_*=*)
      case "$line" in
        auth_candidate_db_connection=PASS|auth_candidate_db_connection=AUTHENTICATION|auth_candidate_db_connection=CONNECTIVITY_OR_TLS|auth_candidate_db_connection=PERMISSION|auth_candidate_db_connection=NOT_VERIFIED|auth_candidate_db_read_only=PASS|auth_candidate_db_read_only=NOT_VERIFIED|auth_candidate_db_schema=EXPECTED|auth_candidate_db_schema=DIFFERENT|auth_candidate_db_schema=MISSING|auth_candidate_db_history=MISSING|auth_candidate_db_history=INCOMPLETE|auth_candidate_db_history=DIVERGENT|auth_candidate_db_history=PENDING|auth_candidate_db_history=NAMES_MATCH|auth_candidate_db_history=PERMISSION|auth_candidate_db_history=AUTHENTICATION|auth_candidate_db_history=CONNECTIVITY_OR_TLS|auth_candidate_db_history=NOT_VERIFIED)
          if [[ "$entered" == true ]] && (( stage_index == 5 )); then printf '%s\n' "$line"; fi ;;
      esac ;;
    auth_candidate_failure=*)
      case "${line#*=}" in
        working-directory-mismatch|missing-executable-or-file|runtime-initialization-failed|packaged-prisma-version-mismatch|prisma-cli-initialization-failed|timed-out-or-terminated|command-unavailable|database-authentication|database-connectivity-or-tls|database-url-schema-or-access|migration-history|migration-history-not-initialized|pending-migrations|schema-engine-error)
          category="${line#*=}" ;;
      esac ;;
  esac
done <<< "$output"

if (( status == 0 && stage_index == ${#stages[@]} )); then
  echo 'auth_candidate_status=PASS'
else
  if [[ "$(migration_status_category "$status" '')" == timed-out-or-terminated ]]; then
    category=timed-out-or-terminated
  elif (( status != 0 && stage_index == 0 )); then
    # An unacknowledged process alone is ambiguous. Docker's recorded state
    # can confirm a startup failure without exposing State.Error.
    state=$(timeout 5s docker inspect --format '{{if .State.Error}}startup-error{{end}}' "$container" 2>/dev/null) || state=''
    if [[ "$state" == startup-error ]]; then category=container-startup-failed; fi
  fi
  final_failure "$status" "$category"
fi
