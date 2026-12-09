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

for service in ai-service api-gateway ai-admission-redis; do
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
const dedicatedTarget = () => {
  try {
    const target = new URL(process.env.DATABASE_URL);
    return ['postgres:', 'postgresql:'].includes(target.protocol) &&
      target.pathname === '/workphelo_ai_dev_pilot' &&
      target.username === 'pilot_app' &&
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
  if (!dedicatedTarget()) {
    report('dedicated_database', 'not-configured-in-ai-runtime');
  } else {
    const { PrismaClient } = require('./prisma/generated/client');
    const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
    try {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const [identity] = await tx.$queryRaw`SELECT current_database() AS db, current_user AS role`;
        if (identity.db !== 'workphelo_ai_dev_pilot' || identity.role !== 'pilot_app') throw new Error();
        await tx.$queryRaw`SELECT CAST(${'ASSISTANT'} AS ai."AiMessageRole")::text`;
        const [ledger] = await tx.$queryRaw`
          SELECT count(*) AS count, COALESCE(sum("costMicros"), 0)::bigint AS held,
            COALESCE(max("policyRevision"), 0) AS revision
          FROM ai."AiDevPilotAttempt"`;
        report('dedicated_database', 'verified-role-schema-and-ledger');
        report('hosted_attempt_count', ledger.count.toString());
        report('hosted_held_micros', ledger.held.toString());
        report('highest_policy_revision', ledger.revision);
      });
    } catch {
      report('dedicated_database', 'configured-but-verification-failed');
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
[[ "$gateway" =~ ^[a-f0-9]{12,64}$ ]] || exit 1
docker exec "$gateway" node -e '
if (process.env.DEPLOY_ENV !== "dev") process.exit(1);
for (const name of ["AI_REQUEST_SIGNING_KEY", "AI_REQUEST_SIGNING_KEY_ID", "AI_ADMISSION_REDIS_URL", "AI_ADMISSION_KEY_HMAC_SECRET"]) {
  console.log(name + "=" + (process.env[name]?.trim() ? "present" : "unset"));
}'
