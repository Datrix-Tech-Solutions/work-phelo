#!/usr/bin/env bash
set +x
set -euo pipefail

deploy_path=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo
network=workphelo-dev-network
inventory_service() (
  local service="$1" image_key="$2" repo ref id
  repo="ghcr.io/datrix-tech-solutions/work-phelo/$service"
  ref=$(read_env_value "$deploy_path/.compose.dev.env" "$image_key" 2>/dev/null) || ref=''
  if [[ "$ref" != "$repo:"* && "$ref" != "$repo@sha256:"* ]] ||
    { [[ ! "${ref##*:}" =~ ^[a-f0-9]{40}$ ]] && [[ ! "$ref" =~ @sha256:[a-f0-9]{64}$ ]]; }; then
    printf 'erp_migration_status service=%s result=NOT_VERIFIED reason=staged-image-unpinned\n' "$service"
    return
  fi
  id=$(timeout 4s docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null) || id=''
  if [[ ! "$id" =~ ^sha256:[a-f0-9]{64}$ ]]; then
    printf 'erp_migration_status service=%s result=NOT_VERIFIED reason=local-image-unavailable\n' "$service"
    return
  fi
  if [[ "$(timeout 4s docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$network" 2>/dev/null || true)" != workphelo-dev ]]; then
    printf 'erp_migration_status service=%s result=NOT_VERIFIED reason=network-unverified\n' "$service"
    return
  fi
  DATABASE_URL=$(read_env_value "$deploy_path/apps/$service/.env.dev" DATABASE_URL 2>/dev/null) || DATABASE_URL=''
  case "$DATABASE_URL" in
    postgres://*|postgresql://*) ;;
    *) printf 'erp_migration_status service=%s result=NOT_VERIFIED reason=staged-database-url-unavailable\n' "$service"; return ;;
  esac
  export DATABASE_URL
  printf 'erp_migration_image service=%s id=%s\n' "$service" "$id"
  if report_migration_status "$service" timeout 13s docker run --rm --pull never \
    --network "$network" --env DATABASE_URL --env NODE_ENV=production \
    --env CHECKPOINT_DISABLE=1 --env PRISMA_HIDE_UPDATE_MESSAGE=1 --entrypoint sh "$id" -ec '
      service="$1"
      schema="/app/apps/$service/prisma/schema.prisma"
      [ -r "$schema" ] || exit 127
      for cli in "/app/apps/$service/node_modules/prisma" /app/node_modules/prisma; do
        [ -f "$cli/build/index.js" ] || continue
        version=$(node -p "require(process.argv[1]).version" "$cli/package.json")
        if [ "$version" != 5.22.0 ]; then
          echo "Error: candidate-packaged-prisma-version-mismatch" >&2
          exit 1
        fi
        exec node "$cli/build/index.js" migrate status --schema "$schema"
      done
      exit 127
    ' _ "$service"; then
    printf 'erp_migration_status service=%s result=PASS\n' "$service"
  else
    printf 'erp_migration_status service=%s result=FAIL\n' "$service"
  fi
)

# Run independently so a failure in one service does not hide the next one.
# No images are pulled or started as application services.
inventory_service hr-service HR_SERVICE_IMAGE
inventory_service notification-service NOTIFICATION_SERVICE_IMAGE
inventory_service subscription-service SUBSCRIPTION_SERVICE_IMAGE
inventory_service marketing-service MARKETING_SERVICE_IMAGE
inventory_service reinsurance-service REINSURANCE_SERVICE_IMAGE
inventory_service accounting-service ACCOUNTING_SERVICE_IMAGE
inventory_service inventory-service INVENTORY_SERVICE_IMAGE
