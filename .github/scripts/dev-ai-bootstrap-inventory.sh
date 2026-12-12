#!/usr/bin/env bash
set -euo pipefail

project=workphelo-dev
service_id() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1"
}

report_service() {
  local service="$1" container
  container="$(service_id "$service")"
  if [[ -z "$container" ]]; then
    printf '%s=absent\n' "$service"
    return
  fi
  [[ "$container" =~ ^[a-f0-9]{12,64}$ ]] || return 1
  printf '%s=' "$service"
  docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$container"
}

for service in auth-service ai-service api-gateway ai-admission-redis; do
  report_service "$service"
done

pilot_postgres="$(docker ps -aq --filter 'label=com.docker.compose.project=workphelo-dev-ai-pilot' \
  --filter 'label=com.docker.compose.service=pilot-postgres')"
if [[ -n "$pilot_postgres" ]]; then
  echo 'standalone_pilot_postgres=container-present'
else
  echo 'standalone_pilot_postgres=container-absent'
fi

admission="$(service_id ai-admission-redis)"
if [[ -n "$admission" ]]; then
  docker inspect --format 'admission_published_ports={{if .HostConfig.PortBindings}}yes{{else}}no{{end}}' "$admission"
  printf 'admission_private_network='
  docker network inspect --format '{{.Internal}}' workphelo-dev_ai-admission 2>/dev/null || echo unknown
  echo 'admission_acl_and_epoch=requires-authorized-redis-identity'
fi

ai="$(service_id ai-service)"
[[ "$ai" =~ ^[a-f0-9]{12,64}$ ]] || exit 1

docker exec -i "$ai" node <<'NODE'
const { connect } = require('node:tls');

const report = (name, value) => console.log(name + '=' + value);
const configured = (name) => Boolean(process.env[name]?.trim());
const aiTarget = () => {
  try {
    const target = new URL(process.env.DATABASE_URL);
    const login = decodeURIComponent(target.username);
    const runtimeLogin = target.hostname.endsWith('.pooler.supabase.com')
      ? (target.port || '5432') === '5432' && /^pilot_app\.[a-z0-9]{20}$/.test(login)
      : login === 'pilot_app';
    return ['postgres:', 'postgresql:'].includes(target.protocol) &&
      target.pathname.length > 1 &&
      runtimeLogin &&
      target.searchParams.get('schema') === 'ai';
  } catch {
    return false;
  }
};

async function inventory() {
  if (process.env.DEPLOY_ENV !== 'dev') throw new Error();
  for (const name of [
    'AI_REQUEST_VERIFICATION_KEYS',
    'AI_MESSAGE_ENCRYPTION_KEYS',
    'AI_FINGERPRINT_KEYS',
    'AI_DEV_OPENAI_API_KEY',
    'AI_DEV_LIVE_PILOT_POLICY',
  ]) report(name, configured(name) ? 'present' : 'unset');
  report('dev_live_enabled', process.env.AI_DEV_LIVE_PILOT_ENABLED === 'true');
  try {
    const { createHash } = require('node:crypto');
    const { parseRuntimeEnv } = require('./dist/config/runtime-env');
    const { listDevLiveGuidance } = require('./dist/inference/dev-live-guidance');
    const { checkDevEgress } = require('./dist/config/dev-egress-gate');
    const policy = parseRuntimeEnv(process.env).AI_DEV_LIVE_PILOT_POLICY;
    if (policy?.mode === 'persistent' && !policy.tenantBeta &&
        policy.principals.length === 1 && await checkDevEgress()) {
      const pins = new Map(listDevLiveGuidance().map(({ binding, envelopeSha256 }) =>
        [binding.entryId, envelopeSha256]));
      if (policy.entries.every(({ entryId, envelopeSha256 }) => pins.get(entryId) === envelopeSha256)) {
        const [{ tenantId, userId }] = policy.principals;
        report('dev_legacy_policy_summary', JSON.stringify({
          revision: policy.revision,
          budgetMicros: policy.budgetMicros,
          principalHash: createHash('sha256').update(JSON.stringify([tenantId, userId])).digest('hex'),
          entries: policy.entries.map(({ entryId }) => entryId),
        }));
      }
    }
  } catch {
    // The optional policy summary never exposes configuration or driver errors.
  }
  if (!aiTarget()) {
    report('ai_runtime_database', 'not-configured-in-ai-runtime');
  } else {
    const { PrismaClient } = require('./prisma/generated/client');
    const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
    try {
      const started = performance.now();
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const [identity] = await tx.$queryRaw`SELECT current_database() AS db, current_user AS role`;
        if (identity.db !== decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)) || identity.role !== 'pilot_app') throw new Error();
        await tx.$queryRaw`SELECT CAST(${'ASSISTANT'} AS ai."AiMessageRole")::text`;
        const [ledger] = await tx.$queryRaw`
          SELECT count(*) AS count, COALESCE(sum("costMicros"), 0)::bigint AS held,
            COALESCE(max("policyRevision"), 0) AS revision
          FROM ai."AiDevPilotAttempt"`;
        report('ai_runtime_database', 'verified-role-schema-and-ledger');
        report('hosted_attempt_count', ledger.count.toString());
        report('hosted_held_micros', ledger.held.toString());
        report('highest_policy_revision', ledger.revision);
        const warmStarted = performance.now();
        for (let i = 0; i < 5; i++) await tx.$queryRaw`SELECT 1 AS probe`;
        report('ai_database_five_warm_queries_ms', Math.round(performance.now() - warmStarted));
      }, { maxWait: 1000, timeout: 6000 });
      report('ai_database_read_only_probe_ms', Math.round(performance.now() - started));
    } catch {
      report('ai_runtime_database', 'configured-but-verification-failed');
    } finally {
      await db.$disconnect().catch(() => {});
    }
  }

  // TLS only. Do not send HTTP, authentication or payload bytes.
  const tls = await new Promise((resolve) => {
    const host = 'api.openai.com';
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: true });
    const finish = (status) => {
      socket.destroy();
      resolve(status);
    };
    socket.setTimeout(3000, () => finish('unavailable'));
    socket.once('error', () => finish('unavailable'));
    socket.once('secureConnect', () => finish('reachable'));
  });
  report('provider_tls', tls);
}

const timeout = setTimeout(() => process.exit(1), 15000);
inventory().catch(() => {
  report('inventory', 'failed');
  process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
NODE

gateway="$(service_id api-gateway)"
if [[ "$gateway" =~ ^[a-f0-9]{12,64}$ ]] && docker exec "$gateway" node -e '
if (process.env.DEPLOY_ENV !== "dev") process.exit(1);
for (const name of ["AI_REQUEST_SIGNING_KEY", "AI_REQUEST_SIGNING_KEY_ID", "AI_ADMISSION_REDIS_URL", "AI_ADMISSION_KEY_HMAC_SECRET"]) {
  console.log(name + "=" + (process.env[name]?.trim() ? "present" : "unset"));
}' 2>/dev/null; then
  :
else
  echo 'gateway_configuration=unavailable'
fi

# Inspect only catalog and privilege metadata through the already-running DEV Auth
# runtime. Its database credential stays within that container.
auth="$(service_id auth-service)"
if [[ ! "$auth" =~ ^[a-f0-9]{12,64}$ ]]; then
  echo 'shared_database_inventory=auth-unavailable'
  exit 1
fi
docker exec -i "$auth" node <<'NODE'
const report = (name, value) => console.log(name + '=' + value);

async function inspect() {
  const url = new URL(process.env.DATABASE_URL);
  if (process.env.DEPLOY_ENV !== 'dev' || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.searchParams.get('schema') !== 'w_auth') throw new Error();
  const { PrismaClient } = require('./prisma/generated/client');
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [state] = await tx.$queryRaw`
        SELECT
          EXISTS (SELECT FROM pg_namespace WHERE nspname = 'w_auth') AS auth_schema,
          EXISTS (SELECT FROM pg_namespace WHERE nspname = 'ai') AS ai_schema,
          EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'ai' AND c.relname = '_prisma_migrations') AS ai_history,
          EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'ai' AND c.relname = '_prisma_migrations'
                    AND has_schema_privilege(n.oid, 'USAGE')
                    AND has_table_privilege(c.oid, 'SELECT')) AS migration_history_readable,
          EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'ai' AND c.relname = 'AiDevPilotAttempt') AS ai_ledger,
          EXISTS (SELECT FROM pg_roles WHERE rolname = 'pilot_app' AND rolcanlogin) AS pilot_app,
          EXISTS (SELECT FROM pg_roles WHERE rolname = 'ai_dev_migrator') AS ai_migrator_role,
          (SELECT rolsuper OR rolcreaterole OR rolcreatedb FROM pg_roles
            WHERE rolname = current_user) AS auth_role_elevated,
          (SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user)
            AS deployment_can_create_roles,
          has_database_privilege(current_database(), 'CREATE WITH GRANT OPTION')
            AS deployment_can_grant_database_create,
          has_database_privilege(current_database(), 'CONNECT WITH GRANT OPTION')
            AS deployment_can_grant_database_connect
      `;
      if (!state.auth_schema) throw new Error();
      for (const [name, value] of Object.entries(state)) report('shared_' + name, value);
      if (state.migration_history_readable) {
        const [history] = await tx.$queryRaw`
          SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied,
            count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS incomplete
          FROM ai."_prisma_migrations"`;
        report('shared_ai_applied_migrations', history.applied.toString());
        report('shared_ai_incomplete_migrations', history.incomplete.toString());
      }
      const [grants] = await tx.$queryRaw`
        SELECT
          EXISTS (SELECT FROM pg_roles WHERE rolname = 'pilot_app' AND
            (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolinherit)) AS elevated,
          EXISTS (SELECT FROM pg_roles r JOIN pg_auth_members m ON m.member = r.oid
            WHERE r.rolname = 'pilot_app') AS member_of_other_role,
          EXISTS (SELECT FROM pg_roles r CROSS JOIN pg_namespace n
            WHERE r.rolname = 'pilot_app' AND n.nspname NOT IN ('ai', 'pg_catalog', 'information_schema')
              AND left(n.nspname, 3) <> 'pg_' AND has_schema_privilege(r.oid, n.oid, 'CREATE')) AS outside_create,
          EXISTS (SELECT FROM pg_roles r CROSS JOIN pg_namespace n JOIN pg_class c ON c.relnamespace = n.oid
            WHERE r.rolname = 'pilot_app' AND n.nspname NOT IN ('ai','pg_catalog','information_schema')
              AND left(n.nspname, 3) <> 'pg_' AND c.relkind IN ('r','p','v','m','f')
              AND has_schema_privilege(r.oid, n.oid, 'USAGE')
              AND (has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
                   OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE'))) AS outside_table_access
      `;
      if (state.pilot_app) {
        for (const [name, value] of Object.entries(grants)) report('shared_pilot_' + name, value);
      }
    });
    report('shared_database_inventory', 'read-only-catalog-verified');
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

const timeout = setTimeout(() => process.exit(1), 12000);
inspect().catch(() => {
  report('shared_database_inventory', 'unavailable');
  process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
NODE

# Only report aggregate timings for the exact non-provider conversation routes.
docker logs --since 45m --tail 500 "$ai" 2>&1 | docker exec -i "$ai" node -e '
  const readline = require("node:readline");
  const samples = {};
  (async () => {
    for await (const line of readline.createInterface({ input: process.stdin })) {
      const start = line.indexOf("{");
      if (start < 0) continue;
      try {
        const item = JSON.parse(line.slice(start));
        if (item.route !== "/api/conversations" || !["GET", "POST"].includes(item.method) ||
            ![200,201,401,403,429,499,503,504].includes(item.status) ||
            !Number.isSafeInteger(item.durationMs) || item.durationMs < 0) continue;
        const key = item.method + "_" + item.status;
        const sample = samples[key] ??= { count: 0, maxMs: 0 };
        sample.count++;
        sample.maxMs = Math.max(sample.maxMs, item.durationMs);
      } catch {}
    }
    console.log("ai_conversation_route_timings=" + JSON.stringify(samples));
  })().catch(() => { process.exitCode = 1; });
'
