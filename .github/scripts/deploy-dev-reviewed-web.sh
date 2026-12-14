#!/usr/bin/env bash
set -euo pipefail
umask 077

# PR #905's successful DEV web build, already pulled by the ordinary deployment.
repository=ghcr.io/datrix-tech-solutions/work-phelo/nextjs-web
revision=38acd1bc6bb9c6d33946f135dcf39d9f17ffc9ed
target="$repository@sha256:febac98a8b24f85a8f0afcf5809ab5ddcebe418c145b180cb47990fa5bf86b24"
compose_sha=ff7e47f76edcfafdbb484cf90e92791838eed4d6abb50636b8a94646818c3b99
deploy_path=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo
compose_file="$deploy_path/infrastructure/docker-compose.dev.yml"
env_file="$deploy_path/.compose.dev.env"
project=workphelo-dev

die() { printf 'DEV web rollout: %s\n' "$*" >&2; exit 1; }
[[ "$#" == 1 && "$1" == true ]] || die 'recovery mode required'
[[ -f "$env_file" && ! -L "$env_file" && -f "$compose_file" ]] || die 'existing DEV Compose installation required'
exec 9>"$deploy_path/.dev-deploy.lock"
flock -n 9 || die 'another DEV deployment is running'

[[ "$(sha256sum < "$compose_file" | cut -d ' ' -f1)" == "$compose_sha" ]] || die 'host Compose file differs from reviewed version'
grep -Fxq 'DEPLOY_ENV=dev' "$env_file" || die 'existing Compose environment is not DEV'
[[ "$(grep -c '^NEXTJS_IMAGE=' "$env_file")" == 1 ]] || die 'expected exactly one existing web image setting'
unset NEXTJS_IMAGE COMPOSE_PROFILES
compose() {
  local config="$1"
  shift
  docker compose --project-name "$project" --env-file "$config" -f "$compose_file" "$@"
}
image_id() { docker image inspect --format '{{.Id}}' "$1"; }
web_container() { compose "$env_file" ps -q nextjs; }
web_state() {
  docker inspect --format '{{.State.Running}} {{.State.Health.Status}} {{.Config.Image}} {{.Image}}' "$1"
}
other_containers() {
  docker ps --no-trunc --filter "label=com.docker.compose.project=$project" \
    --format '{{.ID}} {{.Label "com.docker.compose.service"}}' |
    awk '$2 != "nextjs"' | sort
}
await_web() {
  local expected="$1" current attempt
  for ((attempt=0; attempt<30; attempt++)); do
    current="$(web_container)"
    if [[ -n "$current" && "$(web_state "$current")" == "true healthy $expected" ]] &&
        curl -fsS --max-time 3 -o /dev/null http://127.0.0.1:3000/health; then
      return
    fi
    sleep 3
  done
  return 1
}
render_env() {
  awk -v ref="$1" '/^NEXTJS_IMAGE=/ {$0="NEXTJS_IMAGE=" ref} {print}' "$env_file" > "$2"
}
switch_web() {
  compose "$1" up -d --no-deps --no-build --pull never nextjs
}

candidate_id="$(image_id "$target")" || die 'reviewed digest is absent from the host'
[[ "$candidate_id" =~ ^sha256:[0-9a-f]{64}$ ]] || die 'invalid cached image ID'
old="$(web_container)"
[[ "$old" =~ ^[a-f0-9]{12,64}$ ]] || die 'exactly one existing web container is required'
read -r running health previous previous_id <<< "$(web_state "$old")"
[[ "$running $health" == 'true healthy' ]] || die 'existing web container is unhealthy'
[[ "$previous" == "$repository:"* || "$previous" == "$repository@"* ]] || die 'unexpected rollback repository'
[[ "$previous_id" =~ ^sha256:[0-9a-f]{64}$ && "$(image_id "$previous")" == "$previous_id" ]] ||
  die 'cannot verify rollback image'
before="$(other_containers)"
for service in ai-service api-gateway auth-service; do
  grep -Eq "^[a-f0-9]{64} ${service}$" <<< "$before" || die "expected running $service"
done
await_web "$previous $previous_id" || die 'existing web health probe failed'

staging="$(mktemp -d "$deploy_path/.dev-web.XXXXXX")"
changed=false
committed=false
cleanup() {
  local code="$?"
  trap - EXIT HUP INT TERM
  if [[ "$changed" == true && "$committed" == false ]]; then
    if switch_web "$staging/previous" && await_web "$previous $previous_id" &&
        mv -f -- "$staging/previous" "$env_file"; then
      echo 'DEV web rollout restored the previous healthy image.' >&2
    else
      echo 'DEV web rollback failed. Inspect the nextjs container before another rollout.' >&2
      code=1
    fi
  fi
  rm -f -- "$staging/previous" "$staging/candidate"
  rmdir -- "$staging"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
render_env "$previous" "$staging/previous"
render_env "$target" "$staging/candidate"

changed=true
switch_web "$staging/candidate"
await_web "$target $candidate_id" || die 'reviewed image did not become healthy'
asset="$(docker exec "$(web_container)" sh -c 'grep -rFl "That follow-up needs its own topic." /app/.next/static/chunks | head -n 1')"
[[ "$asset" =~ ^/app/\.next/static/chunks/[A-Za-z0-9_.~-]+\.js$ ]] ||
  die 'installed browser assets do not contain the reviewed Chat feedback'
asset="/_next/${asset#/app/.next/}"
curl -fsS --max-time 10 "http://127.0.0.1:3000$asset" |
  grep -F 'That follow-up needs its own topic.' >/dev/null ||
  die 'web server did not serve the reviewed Chat asset'
[[ "$(other_containers)" == "$before" ]] || die 'unrelated DEV container inventory changed'
mv -f -- "$staging/candidate" "$env_file"
committed=true
printf 'DEV nextjs installed %s (%s)\n' "$target" "$revision"
echo 'DEV web health passed and all other running DEV containers were preserved.'
printf 'Verified Chat asset: %s\n' "$asset"
