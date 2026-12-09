#!/usr/bin/env bash
set -euo pipefail

die() {
  printf 'DEV AI Redis bootstrap: %s\n' "$1" >&2
  exit 1
}

root=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo
project=workphelo-dev
directory="$root/.dev-ai-bootstrap"
acl="$directory/admission.acl"
[[ "${BOOTSTRAP_REDIS_IMAGE:-}" =~ ^docker\.io/library/redis@sha256:[a-f0-9]{64}$ ]] ||
  die 'expected a pinned official Redis image'
[[ "${BOOTSTRAP_REDIS_URL:-}" =~ ^redis://ai-admission:([a-f0-9]{64})@ai-admission-redis:6379/0$ ]] ||
  die 'invalid admission URL'
password="${BASH_REMATCH[1]}"
[[ "${BOOTSTRAP_REDIS_ADMIN:-}" =~ ^[a-f0-9]{64}$ && "$BOOTSTRAP_REDIS_ADMIN" != "$password" ]] ||
  die 'invalid Redis administrator credential'
[[ "${BOOTSTRAP_ADMISSION_HMAC:-}" =~ ^[A-Za-z0-9+/]{43}=$ ]] ||
  die 'invalid admission HMAC key encoding'

find_service() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1"
}
for service in ai-service api-gateway; do
  container="$(find_service "$service")"
  [[ "$container" =~ ^[a-f0-9]{12,64}$ ]] || die 'missing ordinary DEV services'
  docker exec "$container" node -e '
    if (process.env.DEPLOY_ENV !== "dev" || process.env.AI_DEV_LIVE_PILOT_ENABLED !== "false") {
      process.exit(1);
    }' >/dev/null 2>&1 || die 'ordinary DEV services must be running with live inference off'
done
ai="$(find_service ai-service)"

umask 077
[[ ! -L "$directory" && ! -L "$acl" ]] || die 'unsafe ACL path'
mkdir -m 700 -p "$directory"
[[ -O "$directory" && "$(stat -c %a "$directory")" == 700 ]] || die 'unsafe ACL directory permissions'
temporary="$(mktemp "$directory/acl.XXXXXX")"
trap 'rm -f "$temporary"' EXIT
admission_hash="$(printf '%s' "$password" | sha256sum | awk '{print $1}')"
admin_hash="$(printf '%s' "$BOOTSTRAP_REDIS_ADMIN" | sha256sum | awk '{print $1}')"
cat > "$temporary" <<ACL
user default off
user ai-bootstrap-admin on #$admin_hash ~* &* +@all
user ai-admission on #$admission_hash %R~ai:admission:v1:epoch ~ai:admission:v1:{* +info +client|setinfo +get +exists +time +type +pttl +hmget +set +hset +pexpire +del (~ai:admission:v1:epoch ~ai:admission:v1:{* +eval)
ACL

existing="$(find_service ai-admission-redis)"
if [[ -e "$acl" ]]; then
  cmp -s "$temporary" "$acl" || die 'existing ACL differs; preserve it and reconcile credentials'
else
  [[ -z "$existing" ]] || die 'existing Redis container has no matching bootstrap ACL'
  if docker volume inspect workphelo-dev-ai-admission-data >/dev/null 2>&1; then
    die 'existing admission volume has no matching bootstrap ACL'
  fi
  # The directory is private. The Redis container UID can read the bind-mounted hashes.
  chmod 0444 "$temporary"
  ln "$temporary" "$acl" || die 'ACL path already assigned'
fi

if [[ -z "$existing" ]]; then
  DEV_AI_ADMISSION_REDIS_IMAGE="$BOOTSTRAP_REDIS_IMAGE" DEV_AI_ADMISSION_REDIS_ACL_FILE="$acl" \
    docker compose --project-name "$project" --env-file "$root/.compose.dev.env" \
      -f "$root/infrastructure/docker-compose.dev.yml" --profile ai-live \
      up -d --no-deps ai-admission-redis >/dev/null 2>&1 || die 'private Redis startup failed'
fi

redis="$(find_service ai-admission-redis)"
[[ "$redis" =~ ^[a-f0-9]{12,64}$ ]] || die 'private Redis container not found'
[[ "$(docker inspect --format '{{.Config.Image}}' "$redis")" == "$BOOTSTRAP_REDIS_IMAGE" ]] ||
  die 'unexpected Redis image'
[[ "$(docker inspect --format '{{len .HostConfig.PortBindings}} {{range $key, $value := .NetworkSettings.Networks}}{{$key}}{{end}}' "$redis")" == '0 workphelo-dev_ai-admission' ]] ||
  die 'Redis must be private to the admission network with no published port'
[[ "$(docker network inspect --format '{{.Internal}}' workphelo-dev_ai-admission)" == true ]] ||
  die 'admission network must be internal'

redis_call() {
  local secret="$1"
  shift
  printf '%s\n' "$secret" | docker exec -i "$redis" sh -c '
    IFS= read -r REDISCLI_AUTH || exit 1
    export REDISCLI_AUTH
    exec redis-cli --raw --no-auth-warning --user "$@"
  ' sh "$@" 2>/dev/null
}
admin() {
  redis_call "$BOOTSTRAP_REDIS_ADMIN" ai-bootstrap-admin "$@"
}
for _ in {1..15}; do
  [[ "$(admin PING || true)" == PONG ]] && break
  sleep 1
done
[[ "$(admin PING)" == PONG ]] || die 'Redis administrator authentication failed'
[[ "$(admin ACL GETUSER default | sed -n '2p')" == off ]] || die 'default Redis user must be off'
[[ "$(admin ACL DRYRUN ai-admission EVAL 'return 1' 2 ai:admission:v1:epoch 'ai:admission:v1:{check}:read:owner')" == OK ]] ||
  die 'admission EVAL ACL is not ready'
[[ "$(admin ACL DRYRUN ai-admission SET ai:admission:v1:epoch blocked)" != OK ]] ||
  die 'admission user can modify the epoch'
[[ "$(admin ACL DRYRUN ai-admission GET unrelated:key)" != OK ]] ||
  die 'admission user can access unrelated keys'
[[ "$(admin CONFIG GET maxmemory | tail -1)" == 67108864 &&
   "$(admin CONFIG GET maxmemory-policy | tail -1)" == noeviction &&
   "$(admin CONFIG GET appendonly | tail -1)" == yes ]] || die 'Redis limits or durability are wrong'
info="$(admin INFO server | tr -d '\r')"
[[ "$info" =~ (^|$'\n')redis_version:7\. ]] || die 'Redis 7 required'
run_id="$(sed -n 's/^run_id:\([a-f0-9]\{40\}\)$/\1/p' <<<"$info")"
[[ "$run_id" =~ ^[a-f0-9]{40}$ ]] || die 'missing Redis run ID'
tag="$(printf '%s' "$BOOTSTRAP_ADMISSION_HMAC" | docker exec -i "$ai" node -e '
  const key = Buffer.from(require("node:fs").readFileSync(0, "utf8"), "base64");
  if (key.length !== 32) process.exit(1);
  process.stdout.write(require("node:crypto").createHmac("sha256", key)
    .update("workphelo.ai.admission.v1").digest("hex"));
')" || die 'admission HMAC computation failed'
[[ "$tag" =~ ^[a-f0-9]{64}$ ]] || die 'invalid admission HMAC'
expected="$run_id:$tag"
epoch="$(admin GET ai:admission:v1:epoch)"
if [[ -z "$epoch" ]]; then
  [[ "$(admin DBSIZE)" == 0 ]] || die 'existing admission state has no epoch; reconcile it first'
  [[ "$(admin SET ai:admission:v1:epoch "$expected" NX)" == OK ]] || die 'epoch was assigned concurrently'
elif [[ "$epoch" != "$expected" ]]; then
  die 'existing epoch differs; preserve state for recovery'
fi
[[ "$(redis_call "$password" ai-admission GET ai:admission:v1:epoch)" == "$expected" ]] ||
  die 'admission user cannot read the verified epoch'
printf '%s\n' 'Private DEV admission Redis is ready. Live inference remains off.'
