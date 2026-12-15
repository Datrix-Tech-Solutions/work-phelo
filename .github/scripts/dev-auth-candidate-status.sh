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
# Run only the packaged Prisma CLI on the already present image. Skip npm
# resolution, Auth startup, mounts and package/registry downloads.
if report_migration_status auth-service timeout 30s docker run --rm --pull never \
  --network "$network" --env DATABASE_URL --env NODE_ENV=production \
  --env CHECKPOINT_DISABLE=1 --env PRISMA_HIDE_UPDATE_MESSAGE=1 \
  --entrypoint sh "$reference" -ec '
    for cli in /app/apps/auth-service/node_modules/prisma /app/node_modules/prisma; do
      [ -f "$cli/build/index.js" ] || continue
      version=$(node -p "require(process.argv[1]).version" "$cli/package.json")
      if [ "$version" != 5.22.0 ]; then
        echo "Error: candidate-packaged-prisma-version-mismatch" >&2
        exit 1
      fi
      exec node "$cli/build/index.js" migrate status --schema /app/apps/auth-service/prisma/schema.prisma
    done
    exit 127
  '; then
  echo 'auth_candidate_status=PASS'
else
  echo 'auth_candidate_status=FAIL'
fi
