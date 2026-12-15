#!/usr/bin/env bash
set +x
set -euo pipefail

# This script runs only through the dedicated read-only mode of the DEV
# inventory. Do not source deployment env files or issue requests to HR data routes.
project=workphelo-dev
replicas() {
  docker ps --no-trunc --format '{{.ID}}' \
    --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1" 2>/dev/null
}

probe_replica() {
  local service="$1" container="$2" mounts="$3"
  timeout 12s docker exec -i "$container" node - "$service" "$mounts" 2>/dev/null <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const service = process.argv[2];
const env = process.env;
const yes = (value) => value ? 'PASS' : 'FAIL';
const unknown = 'NOT_VERIFIED';
const emit = (key, value) => console.log(key + '=' + value);
const mode = (value, allowed) => allowed.includes(value) ? value : unknown;
const markerKey = 'own-leave:replay:epoch';

async function redis() {
  const source = env.OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL;
  let url;
  try { url = new URL(source); } catch {}
  const runId = env.OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID || '';
  const epoch = env.OWN_LEAVE_PROTOTYPE_REPLAY_EPOCH || '';
  const valid = url && ['redis:', 'rediss:'].includes(url.protocol)
    && url.hostname && url.username === 'own-leave-replay' && url.password
    && ['', '/', '/0'].includes(url.pathname) && !url.search && !url.hash
    && /^[0-9a-f]{40}$/.test(runId) && /^[0-9a-f]{64}$/.test(epoch);
  emit('replay_configuration', yes(valid));
  if (!valid) return;
  const Redis = require('ioredis');
  const client = new Redis(url.href, {
    lazyConnect: true, enableOfflineQueue: false, disableClientInfo: true,
    enableReadyCheck: false, retryStrategy: () => null,
    connectTimeout: 750, commandTimeout: 750, maxRetriesPerRequest: 0,
  });
  client.on('error', () => {});
  try {
    await client.connect();
    const authenticated = (await client.acl('WHOAMI')) === 'own-leave-replay';
    emit('replay_identity', yes(authenticated));
    if (!authenticated) return;
    const [server, memory, replication, cluster, marker] = await Promise.all([
      client.info('server'), client.info('memory'), client.info('replication'),
      client.info('cluster'), client.get(markerKey),
    ]);
    const verifiedRun = server.match(/^run_id:([0-9a-f]{40})\r?$/m)?.[1];
    const verifiedMemory = /^maxmemory_policy:noeviction\r?$/m.test(memory)
      && /^maxmemory:[1-9][0-9]*\r?$/m.test(memory);
    const standalone = /^role:master\r?$/m.test(replication)
      && /^cluster_enabled:0\r?$/m.test(cluster);
    emit('replay_server_pin', yes(verifiedRun === runId));
    emit('replay_memory', yes(verifiedMemory));
    emit('replay_standalone_primary', yes(standalone));
    emit('replay_epoch', yes(marker === epoch));
    if (verifiedRun === runId && marker === epoch && standalone && verifiedMemory)
      emit('authority_token', createHash('sha256').update(runId + epoch).digest('hex'));
  } finally {
    client.disconnect();
  }
}

function audit() {
  const directory = env.OWN_LEAVE_PROTOTYPE_STATE_DIR;
  if (!directory || !path.isAbsolute(directory)) {
    emit('audit_directory', 'FAIL');
    return;
  }
  const uid = process.getuid();
  const dir = fs.lstatSync(directory, { throwIfNoEntry: false });
  emit('audit_directory', yes(dir?.isDirectory() && dir.uid === uid && (dir.mode & 0o777) === 0o700));
  const resolved = dir?.isDirectory() && fs.realpathSync(directory);
  if (!resolved) return;
  const file = fs.lstatSync(path.join(resolved, 'audit.jsonl'), { throwIfNoEntry: false });
  emit('audit_file', yes(file?.isFile() && file.uid === uid && (file.mode & 0o777) === 0o600));
  const mounts = JSON.parse(process.argv[3]);
  const auditFile = path.join(resolved, 'audit.jsonl');
  const mount = mounts.filter(({ Destination }) =>
    auditFile === Destination || auditFile.startsWith(Destination === '/' ? '/' : Destination + '/'),
  ).sort((a, b) => b.Destination.length - a.Destination.length)[0];
  emit('audit_persistent_mount', yes(mount?.RW && ['bind', 'volume'].includes(mount.Type)));
  const space = fs.statfsSync(resolved);
  emit('audit_capacity_snapshot', yes(space.bavail * space.bsize >= 1048576 && (!file || file.size < 1048576)));
}

async function main() {
  emit('clock_sample', Date.now());
  emit('deploy_environment', mode(env.DEPLOY_ENV, ['local', 'dev', 'prod']));
  emit('node_environment', mode(env.NODE_ENV, ['development', 'test', 'production']));
  emit('prototype_flag', env.OWN_LEAVE_PROTOTYPE_ENABLED === 'true' ? 'ON' : 'OFF');
  let config;
  try { config = require('@work-phelo/config'); } catch {}
  emit('prototype_effective', typeof config?.ownLeavePrototypeEnabled === 'function'
    ? (config.ownLeavePrototypeEnabled(env) ? 'ON' : 'OFF') : unknown);
  emit('proof_ttl', config?.OWN_LEAVE_PROOF_SECONDS === 10 ? '10' : unknown);
  if (service === 'api-gateway') {
    // Probe only the expected Compose upstream and its health path.
    if (env.HR_SERVICE_URL !== 'http://hr-service:4002') {
      emit('hr_health_route', unknown);
      return;
    }
    try {
      const response = await fetch('http://hr-service:4002/health', {
        redirect: 'error', signal: AbortSignal.timeout(1000),
      });
      await response.body?.cancel();
      emit('hr_health_route', yes(response.ok));
    } catch { emit('hr_health_route', 'FAIL'); }
    return;
  }
  try { audit(); } catch { emit('audit_probe', unknown); }
  try { await redis(); } catch { emit('replay_probe', unknown); }
}
main().catch(() => { process.exitCode = 1; });
NODE
}

inventory_replicas() {
  local service="$1" ids id index=0 image health mounts before after output sample token digests digest key
  if ! ids="$(replicas "$service")"; then
    printf '%s_replicas=NOT_VERIFIED\n' "$service"
    return
  fi
  for id in $ids; do
    [[ "$id" =~ ^[a-f0-9]{64}$ ]] || continue
    index=$((index + 1))
    printf 'replica service=%s index=%d\n' "$service" "$index"
    image=$(docker inspect --format '{{.Image}}' "$id" 2>/dev/null) || image=''
    if [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]; then
      printf 'installed_image_id=%s\n' "$image"
      # Local image ID is distinct from the registry manifest digest.
      digests=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" 2>/dev/null) || digests=''
      digest=$(printf '%s\n' "$digests" | sed -nE 's/^ghcr\.io\/[a-z0-9_./-]+@(sha256:[a-f0-9]{64})$/\1/p' | sort -u)
      if [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]; then printf 'registry_digest=%s\n' "$digest"
      else echo 'registry_digest=NOT_VERIFIED'; fi
    else
      echo 'installed_image_id=NOT_VERIFIED'
    fi
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id" 2>/dev/null) || health=''
    case "$health" in healthy) echo 'container_health=PASS';; unhealthy|starting) echo 'container_health=FAIL';; *) echo 'container_health=NOT_VERIFIED';; esac
    mounts=$(docker inspect --format '{{json .Mounts}}' "$id" 2>/dev/null) || mounts='[]'
    before=$(date +%s%3N)
    if ! output=$(probe_replica "$service" "$id" "$mounts"); then
      echo 'runtime_probe=NOT_VERIFIED'
      output=''
    fi
    after=$(date +%s%3N)
    sample=$(sed -nE 's/^clock_sample=([0-9]{13})$/\1/p' <<< "$output")
    if [[ "$sample" =~ ^[0-9]{13}$ && "$before" =~ ^[0-9]{13}$ && "$after" =~ ^[0-9]{13}$ ]] && (( after >= before && after - before <= 2000 )); then
      if (( sample >= after - 5000 && sample <= before + 5000 )); then echo 'host_clock_alignment=PASS'
      elif (( sample < before - 5000 || sample > after + 5000 )); then echo 'host_clock_alignment=FAIL'
      else echo 'host_clock_alignment=NOT_VERIFIED'; fi
    else
      echo 'host_clock_alignment=NOT_VERIFIED'
    fi
    output=$(grep -E '^(authority_token=[0-9a-f]{64}|deploy_environment=(local|dev|prod|NOT_VERIFIED)|node_environment=(development|test|production|NOT_VERIFIED)|prototype_(flag|effective)=(ON|OFF|NOT_VERIFIED)|proof_ttl=(10|NOT_VERIFIED)|(hr_health_route|audit_(directory|file|persistent_mount|capacity_snapshot|probe)|replay_(configuration|identity|server_pin|memory|standalone_primary|epoch|probe))=(PASS|FAIL|NOT_VERIFIED))$' <<< "$output" || true)
    local fields='deploy_environment node_environment prototype_flag prototype_effective proof_ttl'
    if [[ "$service" == hr-service ]]; then
      fields+=' audit_directory audit_file audit_persistent_mount audit_capacity_snapshot audit_probe'
      fields+=' replay_configuration replay_identity replay_server_pin replay_memory replay_standalone_primary replay_epoch replay_probe'
    else
      fields+=' hr_health_route'
    fi
    for key in $fields; do
      local field
      field=$(grep -E "^${key}=" <<< "$output" || true)
      if [[ -n "$field" && "$field" != *$'\n'* ]]; then printf '%s\n' "$field"
      else printf '%s=NOT_VERIFIED\n' "$key"; fi
    done
    if [[ "$service" == hr-service ]]; then
      token=$(sed -nE 's/^authority_token=([0-9a-f]{64})$/\1/p' <<< "$output")
      if [[ "$token" =~ ^[0-9a-f]{64}$ ]]; then hr_authorities+=("$token"); verified_hr=$((verified_hr + 1)); fi
      printf '%s\n' 'audit_retention=NOT_VERIFIED' 'audit_rotation=NOT_VERIFIED' \
        'audit_capacity_monitoring=NOT_VERIFIED' 'replay_acl_scope=NOT_VERIFIED'
    fi
  done
  printf '%s_replicas=%d\n' "$service" "$index"
  if [[ "$service" == hr-service ]]; then
    if (( index == 0 || verified_hr != index )); then
      echo 'shared_replay_authority=NOT_VERIFIED'
    elif [[ "$(printf '%s\n' "${hr_authorities[@]}" | sort -u | wc -l | tr -d ' ')" == 1 ]]; then
      echo 'shared_replay_authority=PASS'
    else
      echo 'shared_replay_authority=FAIL'
    fi
  fi
}

hr_authorities=()
verified_hr=0
inventory_replicas api-gateway
inventory_replicas hr-service
printf '%s\n' 'auth_proof_future_iat_allowance_seconds=5 (source-contract)' \
  'host_clock_reference=local-dev-host' 'redis_concurrent_claims=NOT_VERIFIED' \
  'redis_recovery_and_rotation=NOT_VERIFIED'

# The queue Redis probe reads only memory configuration and ACL permissions.
# ACL DRYRUN never executes the tested command. A denied probe stays unknown.
queue=$(replicas redis) || queue=''
echo 'erp_redis_replay_suitability=NOT_VERIFIED'
if [[ "$queue" =~ ^[a-f0-9]{64}$ ]]; then
  memory=$(timeout 5s docker exec "$queue" redis-cli --raw INFO memory 2>/dev/null) || memory=''
  if grep -q '^maxmemory_policy:noeviction' <<< "$memory" && grep -Eq '^maxmemory:[1-9][0-9]*' <<< "$memory"; then
    echo 'erp_redis_bounded_noeviction=PASS'
  elif grep -q '^maxmemory_policy:' <<< "$memory"; then
    echo 'erp_redis_bounded_noeviction=FAIL'
  else
    echo 'erp_redis_bounded_noeviction=NOT_VERIFIED'
  fi
  marker_write=$(timeout 5s docker exec "$queue" redis-cli --raw ACL DRYRUN default SET own-leave:replay:epoch inventory-probe 2>/dev/null) || marker_write=''
  if [[ "$marker_write" == OK ]]; then echo 'erp_redis_default_cannot_replace_marker=FAIL'
  else echo 'erp_redis_default_cannot_replace_marker=NOT_VERIFIED'; fi
fi

# Probe only the running Auth image. The deployment gate is still authoritative
# for a different candidate image. Do not install packages or start Auth.
auth=$(replicas auth-service) || auth=''
echo 'auth_status_target=running-container'
if [[ "$auth" =~ ^[a-f0-9]{64}$ ]]; then
  if report_migration_status auth-service timeout 25s docker exec "$auth" sh -c '
    export CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
    for cli in /app/apps/auth-service/node_modules/prisma/build/index.js /app/node_modules/prisma/build/index.js; do
      if [ -f "$cli" ]; then
        exec node "$cli" migrate status --schema /app/apps/auth-service/prisma/schema.prisma
      fi
    done
    exit 127
  '; then
    echo 'auth_running_migration_status=PASS'
  else
    echo 'auth_running_migration_status=FAIL'
  fi
else
  echo 'auth_running_migration_status=NOT_VERIFIED'
fi
