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

printf 'auth_candidate_revision=%s\nauth_candidate_digest=%s\n' "$AUTH_CANDIDATE_SHA" "$AUTH_CANDIDATE_DIGEST"

# The pinned image runs a fixed POSIX shell probe. Only this shell can emit
# stage markers. Subprocess output stays in memory inside the container.
worker="$(declare -f migration_status_category)
$(cat <<'WORKER'
echo 'auth_candidate_stage=container-process result=PASS'
fail() {
  printf 'auth_candidate_failure=%s\n' "$1"
  exit "$2"
}

directory=$(pwd -P 2>/dev/null) || fail working-directory-mismatch 1
[ "$directory" = /app/apps/auth-service ] || fail working-directory-mismatch 1
echo 'auth_candidate_stage=working-directory result=PASS'

command -v node >/dev/null 2>&1 || fail missing-executable-or-file 127
node -e 'if (process.versions.node.split(".")[0] !== "20") process.exit(1)' >/dev/null 2>&1 ||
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
if output=$(node "$cli" migrate status --schema "$schema" 2>&1); then
  echo 'auth_candidate_stage=migrate-status result=PASS'
else
  status=$?
  echo 'auth_candidate_stage=migrate-status result=FAIL'
  fail "$(migration_status_category "$status" "$output")" "$status"
fi
WORKER
)"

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
  --env PRISMA_HIDE_UPDATE_MESSAGE=1 --entrypoint sh "$reference" -c "$worker" 2>/dev/null); then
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
output=$(timeout 30s docker start --attach "$container" 2>&1) || status=$?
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
    auth_candidate_failure=*)
      case "${line#*=}" in
        working-directory-mismatch|missing-executable-or-file|runtime-initialization-failed|packaged-prisma-version-mismatch|prisma-cli-initialization-failed|timed-out-or-terminated|command-unavailable|database-authentication|database-connectivity-or-tls|database-url-schema-or-access|migration-history|pending-migrations)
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
