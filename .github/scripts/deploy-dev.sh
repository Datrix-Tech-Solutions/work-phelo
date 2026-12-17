#!/usr/bin/env bash

set -euo pipefail

DEPLOY_ENV="dev"
DEPLOY_PATH="/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo"
COMPOSE_FILE="${DEPLOY_PATH}/infrastructure/docker-compose.dev.yml"
COMPOSE_ENV_FILE="${DEPLOY_PATH}/.compose.dev.env"
COMPOSE_PROJECT_NAME="workphelo-dev"
HELPER_FILE="${DEPLOY_PATH}/.github/scripts/deploy-common.sh"

[[ -f "$HELPER_FILE" ]] || {
  echo "✗ Missing deploy helper at ${HELPER_FILE}. Upload step did not complete." >&2
  exit 1
}

# shellcheck source=/dev/null
source "$HELPER_FILE"

exec 9>"$DEPLOY_PATH/.dev-deploy.lock"
flock -n 9 || die "Another DEV deployment is running"

section "WorkPhelo Dev Deployment"
log "SHA: ${BUILD_SHA:-unknown}"
log "Ref: ${BUILD_REF:-unknown}"
log "Time: $(date -u +%Y-%m-%dT%H:%M:%SZ)"

require_command docker

validate_required_envs "$DEPLOY_ENV"
warn_optional_envs
ensure_deploy_dirs
mkdir -p "${DEPLOY_PATH}/apps/ai-service"

requested_ai_live="${AI_DEV_LIVE_PILOT_ENABLED:-false}"
recovery_skip_migrations_and_seeds="${DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS:-false}"
case "$recovery_skip_migrations_and_seeds" in
  false|true) ;;
  *) die "Invalid DEV recovery flag" ;;
esac
erp_migration_mode="${DEV_ERP_MIGRATION_MODE:-verify}"
case "$erp_migration_mode" in verify|auto|auto-first|auto-coordinated) ;; *) die "Invalid DEV ERP migration mode" ;; esac
auth_seed="${DEV_AUTH_SEED_ENABLED:-false}"
hr_seed="${DEV_HR_SEED_ENABLED:-false}"
for seed_flag in "$auth_seed" "$hr_seed"; do
  case "$seed_flag" in true|false) ;; *) die "Invalid DEV seed flag" ;; esac
done
[[ "$requested_ai_live" == false || "$requested_ai_live" == true ]] || die "Invalid DEV AI live flag"
full_deploy=false
[[ -f "$COMPOSE_ENV_FILE" ]] || full_deploy=true
ai_live=false
replace_ai="$full_deploy"
gateway_live=false
gateway_env="${DEPLOY_PATH}/apps/api-gateway/.env.dev"
if [[ "$full_deploy" == false ]]; then
  gateway_live="$(read_env_value "$gateway_env" AI_DEV_LIVE_PILOT_ENABLED || printf false)"
fi

# An armed rollout is AI-only. Shared services always follow the ordinary path.
maintenance_off="${DEV_AI_MAINTENANCE_OFF:-false}"
if [[ "$maintenance_off" == true ]]; then
  [[ "$requested_ai_live" == false && "$recovery_skip_migrations_and_seeds" == true &&
     "$full_deploy" == false && "${DEV_AI_EXPLICIT_ROLLOUT:-false}" == false &&
     "$CHANGED_SERVICES" == '["ai-service","api-gateway"]' ]] ||
    die "DEV AI maintenance requires inference off, recovery mode, and the exact AI/Gateway scope"
  replace_ai=true
  gateway_live=false
elif [[ "$requested_ai_live" == true ]] && service_changed ai-service; then
  non_ai_change=false
  for service in auth-service hr-service notification-service subscription-service marketing-service reinsurance-service accounting-service inventory-service nextjs-web; do
    if service_changed "$service"; then non_ai_change=true; fi
  done
  if [[ "$non_ai_change" == false && "$full_deploy" == false ]] &&
    { [[ "${DEV_AI_EXPLICIT_ROLLOUT:-false}" == true ]] || ! service_changed api-gateway; } &&
    bash "${DEPLOY_PATH}/.github/scripts/dev-ai-egress-control.sh" require-armed "$BUILD_SHA"; then
    [[ "$recovery_skip_migrations_and_seeds" == true ]] ||
      die "DEV AI live rollout requires ERP migration and seed recovery mode"
    ai_live=true
    replace_ai=true
    gateway_live=true
    export COMPOSE_PROFILES=ai-live
  else
    log "DEV AI image deferred; preserving existing AI until a guarded rollout"
  fi
elif [[ "$full_deploy" == true ]] || { service_changed ai-service && [[ "$gateway_live" == false ]]; }; then
  replace_ai=true
fi
if [[ "${DEV_AI_EXPLICIT_ROLLOUT:-false}" == true && "$ai_live" != true ]]; then
  die "Explicit DEV AI rollout requires verified egress for the current revision"
fi
if [[ "$ai_live" == false ]]; then unset COMPOSE_PROFILES; fi

previous_ai="$(docker_compose ps -aq ai-service 2>/dev/null || true)"
selected_services=()
for service in api-gateway auth-service hr-service notification-service subscription-service marketing-service reinsurance-service accounting-service inventory-service nextjs-web; do
  if service_changed "$service"; then
    if [[ "$service" == nextjs-web ]]; then selected_services+=(nextjs)
    else selected_services+=("$service"); fi
  fi
done
if [[ "$replace_ai" == true && "$ai_live" == false ]]; then selected_services+=(ai-service); fi
if [[ "$replace_ai" == false ]]; then
  # Keep the previous image ref even if CI built an unarmed candidate.
  CHANGED_SERVICES="${CHANGED_SERVICES//\"ai-service\"/}"
fi

API_GATEWAY_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "API_GATEWAY_IMAGE" "api-gateway" "api-gateway" "dev")"
AUTH_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "AUTH_SERVICE_IMAGE" "auth-service" "auth-service" "dev")"
HR_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "HR_SERVICE_IMAGE" "hr-service" "hr-service" "dev")"
NOTIFICATION_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "NOTIFICATION_SERVICE_IMAGE" "notification-service" "notification-service" "dev")"
SUBSCRIPTION_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "SUBSCRIPTION_SERVICE_IMAGE" "subscription-service" "subscription-service" "dev")"
MARKETING_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "MARKETING_SERVICE_IMAGE" "marketing-service" "marketing-service" "dev")"
REINSURANCE_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "REINSURANCE_SERVICE_IMAGE" "reinsurance-service" "reinsurance-service" "dev")"
ACCOUNTING_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "ACCOUNTING_SERVICE_IMAGE" "accounting-service" "accounting-service" "dev")"
INVENTORY_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "INVENTORY_SERVICE_IMAGE" "inventory-service" "inventory-service" "dev")"
AI_SERVICE_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "AI_SERVICE_IMAGE" "ai-service" "ai-service" "dev")"
is_sha_tagged_workphelo_ref "$AI_SERVICE_IMAGE" || die "AI requires a SHA-tagged image; build ai-service before adoption"
NEXTJS_IMAGE="$(resolve_image_ref "$COMPOSE_ENV_FILE" "NEXTJS_IMAGE" "nextjs-web" "nextjs-web" "dev")"

# A failed ERP rollout can leave candidate image references on disk. Guarded
# AI releases keep the healthy running ERP images and verify their migrations.
running_guarded_image() {
  local service="$1" repository="$2" container state health ref digest local_digest
  container="$(docker_compose ps -q "$service")" || return 1
  [[ "$container" =~ ^[a-f0-9]{12,64}$ ]] || return 1
  state="$(docker inspect --format '{{if .State.Running}}{{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}} {{.Config.Image}} {{.Image}}{{end}}' "$container")" || return 1
  read -r health ref digest <<< "$state"
  [[ "$health" == healthy && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || return 1
  if [[ "$repository" == nextjs-web && "$ref" == "$IMAGE_PREFIX/nextjs-web@sha256:"* ]]; then
    [[ "${ref##*@sha256:}" =~ ^[a-f0-9]{64}$ ]] || return 1
  else
    [[ "$ref" == "$IMAGE_PREFIX/$repository:"* ]] && is_sha_tagged_workphelo_ref "$ref" || return 1
  fi
  local_digest="$(docker image inspect --format '{{.Id}}' "$ref")" || return 1
  [[ "$local_digest" == "$digest" ]] || return 1
  printf '%s\n' "$ref"
}

if [[ "$ai_live" == true ]]; then
  for target in AUTH_SERVICE:auth-service HR_SERVICE:hr-service \
    NOTIFICATION_SERVICE:notification-service SUBSCRIPTION_SERVICE:subscription-service \
    MARKETING_SERVICE:marketing-service REINSURANCE_SERVICE:reinsurance-service \
    ACCOUNTING_SERVICE:accounting-service INVENTORY_SERVICE:inventory-service NEXTJS:nextjs-web; do
    key="${target%%:*}_IMAGE"
    repository="${target#*:}"
    service="$repository"
    if [[ "$repository" == nextjs-web ]]; then service=nextjs; fi
    live_ref="$(running_guarded_image "$service" "$repository")" ||
      die "Guarded DEV AI rollout cannot verify running $service image"
    printf -v "$key" '%s' "$live_ref"
  done
  log "DEV AI guarded rollout retained verified running ERP and web images"
fi

section "Compose Env"
write_env_file "$COMPOSE_ENV_FILE" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME}" \
  "IMAGE_PREFIX=${IMAGE_PREFIX}" \
  "API_GATEWAY_IMAGE=${API_GATEWAY_IMAGE}" \
  "AUTH_SERVICE_IMAGE=${AUTH_SERVICE_IMAGE}" \
  "HR_SERVICE_IMAGE=${HR_SERVICE_IMAGE}" \
  "NOTIFICATION_SERVICE_IMAGE=${NOTIFICATION_SERVICE_IMAGE}" \
  "SUBSCRIPTION_SERVICE_IMAGE=${SUBSCRIPTION_SERVICE_IMAGE}" \
  "MARKETING_SERVICE_IMAGE=${MARKETING_SERVICE_IMAGE}" \
  "REINSURANCE_SERVICE_IMAGE=${REINSURANCE_SERVICE_IMAGE}" \
  "ACCOUNTING_SERVICE_IMAGE=${ACCOUNTING_SERVICE_IMAGE}" \
  "INVENTORY_SERVICE_IMAGE=${INVENTORY_SERVICE_IMAGE}" \
  "AI_SERVICE_IMAGE=${AI_SERVICE_IMAGE}" \
  "NEXTJS_IMAGE=${NEXTJS_IMAGE}" \
  "WEB_PUBLIC_API_URL=${WEB_PUBLIC_API_URL:-https://dev-api.workphelo.com/api/v1}" \
  "WEB_PUBLIC_APP_BASE_URL=${WEB_PUBLIC_APP_BASE_URL:-https://dev-app.workphelo.com}"
log "✓ ${COMPOSE_ENV_FILE}"

ai_gateway_values=()
ai_service_values=()
if [[ "$ai_live" == true ]]; then
  for name in DEV_AI_DATABASE_URL DEV_AI_SHARED_DB_TARGET_SHA256 DEV_AI_ADMISSION_REDIS_IMAGE DEV_AI_ADMISSION_REDIS_ACL_FILE \
    AI_DEV_OPENAI_API_KEY AI_DEV_LIVE_PILOT_POLICY AI_REQUEST_SIGNING_KEY AI_REQUEST_SIGNING_KEY_ID \
    AI_REQUEST_VERIFICATION_KEYS AI_MESSAGE_ENCRYPTION_KEYS AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID \
    AI_FINGERPRINT_KEYS AI_FINGERPRINT_ACTIVE_KEY_ID AI_ADMISSION_REDIS_URL AI_ADMISSION_KEY_HMAC_SECRET; do
    value="${!name:-}"
    if [[ -z "$value" || "$value" == *$'\n'* || "$value" == *$'\r'* || "$value" == *'$'* ]]; then
      die "Missing or invalid DEV AI input: $name"
    fi
  done
  unset value
  [[ "$DEV_AI_ADMISSION_REDIS_IMAGE" =~ @sha256:[0-9a-f]{64}$ ]] || die "Pin DEV AI admission Redis by digest"
  [[ "$DEV_AI_ADMISSION_REDIS_ACL_FILE" == /* && -f "$DEV_AI_ADMISSION_REDIS_ACL_FILE" ]] || die "Missing host Redis ACL file"
  ai_gateway_values=(
    "AI_REQUEST_SIGNING_KEY=${AI_REQUEST_SIGNING_KEY}"
    "AI_REQUEST_SIGNING_KEY_ID=${AI_REQUEST_SIGNING_KEY_ID}"
    "AI_ADMISSION_REDIS_URL=${AI_ADMISSION_REDIS_URL}"
    "AI_ADMISSION_KEY_HMAC_SECRET=${AI_ADMISSION_KEY_HMAC_SECRET}"
  )
  ai_service_values=(
    "AI_DEV_LIVE_PILOT_POLICY=${AI_DEV_LIVE_PILOT_POLICY}"
    "AI_DEV_EGRESS_GATE_PATH=/run/workphelo-ai-egress/ready"
    "AI_DEV_OPENAI_PROJECT=proj_7rmM2YsAWT2cG22kfp0e5p42"
    "AI_DEV_OPENAI_API_KEY=${AI_DEV_OPENAI_API_KEY}"
    "DATABASE_URL=${DEV_AI_DATABASE_URL}"
    "AI_REQUEST_VERIFICATION_KEYS=${AI_REQUEST_VERIFICATION_KEYS}"
    "AI_MESSAGE_ENCRYPTION_KEYS=${AI_MESSAGE_ENCRYPTION_KEYS}"
    "AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID=${AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID}"
    "AI_FINGERPRINT_KEYS=${AI_FINGERPRINT_KEYS}"
    "AI_FINGERPRINT_ACTIVE_KEY_ID=${AI_FINGERPRINT_ACTIVE_KEY_ID}"
  )
fi

if [[ "$ai_live" == false && "$gateway_live" == true ]] && service_changed api-gateway; then
  for name in AI_REQUEST_SIGNING_KEY AI_REQUEST_SIGNING_KEY_ID AI_ADMISSION_REDIS_URL AI_ADMISSION_KEY_HMAC_SECRET; do
    value="$(read_env_value "$gateway_env" "$name")" || die "Missing preserved DEV Gateway signing input: $name"
    ai_gateway_values+=("$name=$value")
  done
  unset value
fi

section "Service Env Files"
if [[ "$ai_live" == true || "$full_deploy" == true ]] || service_changed api-gateway; then
write_env_file "$gateway_env" \
  "PORT=4000" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "JWT_SECRET=${JWT_SECRET}" \
  "ALLOWED_ORIGINS=${ALLOWED_ORIGINS}" \
  "AUTH_SERVICE_URL=http://auth-service:4001" \
  "HR_SERVICE_URL=http://hr-service:4002" \
  "NOTIFICATION_SERVICE_URL=http://notification-service:4004" \
  "SUBSCRIPTION_SERVICE_URL=http://subscription-service:4005" \
  "MARKETING_SERVICE_URL=http://marketing-service:4006" \
  "REINSURANCE_SERVICE_URL=http://reinsurance-service:4007" \
  "ACCOUNTING_SERVICE_URL=http://accounting-service:4008" \
  "INVENTORY_SERVICE_URL=http://inventory-service:4009" \
  "AI_SERVICE_URL=http://ai-service:4011" \
  "AI_DEV_LIVE_PILOT_ENABLED=${gateway_live}" \
  "AI_REQUEST_SIGNING_ENABLED=${gateway_live}" \
  "AI_RESOURCE_SAFEGUARDS_ENABLED=${gateway_live}" \
  "AI_INTERNAL_DEMO_ENABLED=false" \
  "${ai_gateway_values[@]}"

fi

# Availability is not execution authorization. Inject execution inputs only when opted in.
if [[ "$replace_ai" == true ]]; then
write_env_file "${DEPLOY_PATH}/apps/ai-service/.env.dev" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "AI_SERVICE_PORT=4011" \
  "AI_PROVIDER=mock" \
  "AI_POLICY_VERSION=dev-eligibility-v1" \
  "JWT_SECRET=${JWT_SECRET}" \
  "AI_AUTHENTICATED_ROUTES_ENABLED=true" \
  "AI_DEV_LIVE_PILOT_ENABLED=${ai_live}" \
  "AI_ENABLED=false" \
  "AI_MOCK_ENABLED=false" \
  "AI_INTERNAL_DEMO_ENABLED=false" \
  "AI_PERSISTENCE_ENABLED=${ai_live}" \
  "AI_MESSAGE_ENCRYPTION_ENABLED=${ai_live}" \
  "AI_MESSAGE_OPERATIONS_ENABLED=${ai_live}" \
  "AI_REQUEST_VERIFICATION_ENABLED=${ai_live}" \
  "AI_CONVERSATION_HTTP_ENABLED=${ai_live}" \
  "AI_RESOURCE_SAFEGUARDS_ENABLED=${ai_live}" \
  "AI_RETENTION_CLEANUP_ENABLED=${ai_live}" \
  "AI_RETENTION_SCHEDULER_ENABLED=${ai_live}" \
  "${ai_service_values[@]}"

fi

write_erp_env_file() {
  local service_path="${1%/.env.dev}"
  if [[ "$ai_live" == false ]] &&
    { [[ "$full_deploy" == true ]] || service_changed "${service_path##*/}"; }; then
    write_env_file "$@"
  fi
}

write_erp_env_file "${DEPLOY_PATH}/apps/auth-service/.env.dev" \
  "PORT=4001" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema w_auth)" \
  "RABBITMQ_URL=${RABBITMQ_URL}" \
  "JWT_SECRET=${JWT_SECRET}" \
  "ALLOWED_ORIGINS=${ALLOWED_ORIGINS}" \
  "FRONTEND_BASE_URL=${AUTH_FRONTEND_BASE_URL}" \
  "APP_URL=${AUTH_FRONTEND_BASE_URL}" \
  "FRONTEND_URL=${AUTH_FRONTEND_BASE_URL}" \
  "CAREERS_SITE_URL=${AUTH_CAREERS_SITE_URL:-}" \
  "COOKIE_SECURE=${AUTH_COOKIE_SECURE}" \
  "COOKIE_SAME_SITE=${AUTH_COOKIE_SAME_SITE}" \
  "GOOGLE_CLIENT_ID=${AUTH_GOOGLE_CLIENT_ID}" \
  "GOOGLE_CLIENT_SECRET=${AUTH_GOOGLE_CLIENT_SECRET}" \
  "GOOGLE_CALLBACK_URL=${AUTH_GOOGLE_CALLBACK_URL}" \
  "MICROSOFT_CLIENT_ID=${AUTH_MICROSOFT_CLIENT_ID}" \
  "MICROSOFT_CLIENT_SECRET=${AUTH_MICROSOFT_CLIENT_SECRET}" \
  "MICROSOFT_CALLBACK_URL=${AUTH_MICROSOFT_CALLBACK_URL}" \
  "SUPER_ADMIN_EMAIL=${SUPER_ADMIN_EMAIL}" \
  "AUTH_TENANT_ASSET_STORAGE_PROVIDER=${AUTH_TENANT_ASSET_STORAGE_PROVIDER}" \
  "AUTH_TENANT_ASSET_S3_BUCKET=${AUTH_TENANT_ASSET_S3_BUCKET}" \
  "AUTH_TENANT_ASSET_S3_REGION=${AUTH_TENANT_ASSET_S3_REGION}" \
  "AUTH_TENANT_ASSET_S3_PREFIX=${AUTH_TENANT_ASSET_S3_PREFIX}" \
  "AUTH_TENANT_ASSET_SIGNED_URL_TTL_SECONDS=${AUTH_TENANT_ASSET_SIGNED_URL_TTL_SECONDS}" \
  "AUTH_TENANT_ASSET_CLOUDINARY_ROOT_FOLDER=${AUTH_TENANT_ASSET_CLOUDINARY_ROOT_FOLDER:-}" \
  "CLOUDINARY_CLOUD_NAME=${CLOUDINARY_CLOUD_NAME:-}" \
  "CLOUDINARY_API_KEY=${CLOUDINARY_API_KEY:-}" \
  "CLOUDINARY_API_SECRET=${CLOUDINARY_API_SECRET:-}" \
  "AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}" \
  "AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES=${INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES}"


write_erp_env_file "${DEPLOY_PATH}/apps/hr-service/.env.dev" \
  "PORT=4002" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema hr)" \
  "RABBITMQ_URL=${RABBITMQ_URL}" \
  "REDIS_URL=redis://redis:6379" \
  "JWT_SECRET=${JWT_SECRET}" \
  "ALLOWED_ORIGINS=${ALLOWED_ORIGINS}" \
  "FRONTEND_BASE_URL=${AUTH_FRONTEND_BASE_URL}" \
  "FIELD_ENCRYPTION_KEY=${HR_FIELD_ENCRYPTION_KEY}" \
  "FIELD_HMAC_KEY=${HR_FIELD_HMAC_KEY}" \
  "AUTH_TENANT_ASSET_STORAGE_PROVIDER=${AUTH_TENANT_ASSET_STORAGE_PROVIDER}" \
  "AUTH_TENANT_ASSET_S3_BUCKET=${AUTH_TENANT_ASSET_S3_BUCKET}" \
  "AUTH_TENANT_ASSET_S3_REGION=${AUTH_TENANT_ASSET_S3_REGION}" \
  "AUTH_TENANT_ASSET_SIGNED_URL_TTL_SECONDS=${AUTH_TENANT_ASSET_SIGNED_URL_TTL_SECONDS}" \
  "CLOUDINARY_CLOUD_NAME=${CLOUDINARY_CLOUD_NAME:-}" \
  "CLOUDINARY_API_KEY=${CLOUDINARY_API_KEY:-}" \
  "CLOUDINARY_API_SECRET=${CLOUDINARY_API_SECRET:-}" \
  "AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID}" \
  "AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}" \
  "ACCOUNTING_SERVICE_URL=http://accounting-service:4008" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES=${INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES}"

write_erp_env_file "${DEPLOY_PATH}/apps/notification-service/.env.dev" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "PORT=4004" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema notify)" \
  "RABBITMQ_URL=${RABBITMQ_URL}" \
  "JWT_SECRET=${JWT_SECRET}" \
  "FRONTEND_BASE_URL=${AUTH_FRONTEND_BASE_URL}" \
  "CAREERS_SITE_URL=${AUTH_CAREERS_SITE_URL:-}" \
  "RESEND_API_KEY=${NOTIFY_RESEND_API_KEY}" \
  "RESEND_FROM_EMAIL=${NOTIFY_RESEND_FROM_EMAIL}" \
  "SMS_PROVIDER=${NOTIFY_SMS_PROVIDER:-termii}" \
  "TERMII_API_KEY=${NOTIFY_TERMII_API_KEY:-}" \
  "TERMII_SENDER_ID=${NOTIFY_TERMII_SENDER_ID:-WorkPhelo}" \
  "PILOSMS_API_KEY=${NOTIFY_PILOSMS_API_KEY:-}" \
  "PILOSMS_SENDER_ID=${NOTIFY_PILOSMS_SENDER_ID:-WorkPhelo}" \
  "SASUSYNC_API_KEY=${NOTIFY_SASUSYNC_API_KEY:-}" \
  "SASUSYNC_SENDER_ID=${NOTIFY_SASUSYNC_SENDER_ID:-WorkPhelo}" \
  "SASUSYNC_BASE_URL=${NOTIFY_SASUSYNC_BASE_URL:-https://sms.sasusync.com}" \
  "SASUSYNC_SANDBOX=${NOTIFY_SASUSYNC_SANDBOX:-true}" \
  "AGOOSMS_API_KEY=${NOTIFY_AGOOSMS_API_KEY:-}" \
  "AGOOSMS_BASE_URL=${NOTIFY_AGOOSMS_BASE_URL:-https://api.agoosms.com}" \
  "AGOOSMS_SANDBOX=${NOTIFY_AGOOSMS_SANDBOX:-true}" \
  "AGOOSMS_SANDBOX_PATH=${NOTIFY_AGOOSMS_SANDBOX_PATH:-/v1/sms/send}" \
  "AGOOSMS_LIVE_PATH=${NOTIFY_AGOOSMS_LIVE_PATH:-/v1/sms/send}"

write_erp_env_file "${DEPLOY_PATH}/apps/subscription-service/.env.dev" \
  "PORT=4005" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=${DATABASE_URL}" \
  "RABBITMQ_URL=${RABBITMQ_URL}"

write_erp_env_file "${DEPLOY_PATH}/apps/marketing-service/.env.dev" \
  "PORT=4006" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema marketing)" \
  "JWT_SECRET=${JWT_SECRET}" \
  "HR_SERVICE_URL=http://hr-service:4002" \
  "ACCOUNTING_SERVICE_URL=http://accounting-service:4008" \
  "AUTH_SERVICE_URL=http://auth-service:4001" \
  "RABBITMQ_URL=${RABBITMQ_URL}" \
  "SMS_SENDER_READINESS_MODE=${MARKETING_SMS_SENDER_READINESS_MODE:-legacy}" \
  "SMS_SENDER_PROVIDER_STATUS_MAX_AGE_HOURS=${MARKETING_SMS_SENDER_PROVIDER_STATUS_MAX_AGE_HOURS:-24}" \
  "CALENDAR_OAUTH_REDIRECT_URL=${WEB_PUBLIC_APP_BASE_URL:-https://dev-app.workphelo.com}/calendar/callback" \
  "CALENDAR_TOKEN_ENCRYPTION_KEY=${CALENDAR_TOKEN_ENCRYPTION_KEY:-}" \
  "GOOGLE_CALENDAR_CLIENT_ID=${GOOGLE_CALENDAR_CLIENT_ID:-}" \
  "GOOGLE_CALENDAR_CLIENT_SECRET=${GOOGLE_CALENDAR_CLIENT_SECRET:-}" \
  "MICROSOFT_CALENDAR_CLIENT_ID=${MICROSOFT_CALENDAR_CLIENT_ID:-}" \
  "MICROSOFT_CALENDAR_CLIENT_SECRET=${MICROSOFT_CALENDAR_CLIENT_SECRET:-}" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES=${INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES}"

write_erp_env_file "${DEPLOY_PATH}/apps/reinsurance-service/.env.dev" \
  "PORT=4007" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema reinsurance)" \
  "JWT_SECRET=${JWT_SECRET}" \
  "RABBITMQ_URL=${RABBITMQ_URL}" \
  "AUTH_SERVICE_URL=http://auth-service:4001" \
  "ACCOUNTING_SERVICE_URL=http://accounting-service:4008" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "REINSURANCE_DOCUMENT_STORAGE_PROVIDER=${REINSURANCE_DOCUMENT_STORAGE_PROVIDER}" \
  "REINSURANCE_DOCUMENT_CLOUDINARY_ROOT_FOLDER=${REINSURANCE_DOCUMENT_CLOUDINARY_ROOT_FOLDER}" \
  "REINSURANCE_DOCUMENT_SIGNED_URL_TTL_SECONDS=${REINSURANCE_DOCUMENT_SIGNED_URL_TTL_SECONDS}" \
  "CLOUDINARY_CLOUD_NAME=${CLOUDINARY_CLOUD_NAME}" \
  "CLOUDINARY_API_KEY=${CLOUDINARY_API_KEY}" \
  "CLOUDINARY_API_SECRET=${CLOUDINARY_API_SECRET}" \
  "REINSURANCE_TENANT_PROFILE_CACHE_TTL_SECONDS=${REINSURANCE_TENANT_PROFILE_CACHE_TTL_SECONDS}"

write_erp_env_file "${DEPLOY_PATH}/apps/accounting-service/.env.dev" \
  "AUTH_SERVICE_URL=http://auth-service:4001" \
  "NOTIFICATION_SERVICE_URL=http://notification-service:4004" \
  "PORT=4008" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "DATABASE_URL=$(db_url_for_schema accounting)" \
  "JWT_SECRET=${JWT_SECRET}" \
  "HR_SERVICE_URL=http://hr-service:4002" \
  "MARKETING_SERVICE_URL=http://marketing-service:4006" \
  "INVENTORY_SERVICE_URL=http://inventory-service:4009" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES=${INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES}"

write_erp_env_file "${DEPLOY_PATH}/apps/inventory-service/.env.dev" \
  "DATABASE_URL=$(db_url_for_schema inventory)" \
  "INVENTORY_SERVICE_PORT=4009" \
  "DEPLOY_ENV=${DEPLOY_ENV}" \
  "NODE_ENV=production" \
  "ENABLE_SWAGGER=true" \
  "JWT_SECRET=${JWT_SECRET}" \
  "ACCOUNTING_SERVICE_URL=http://accounting-service:4008" \
  "AUTH_SERVICE_URL=http://auth-service:4001" \
  "INTERNAL_SERVICE_AUTH_SECRET=${INTERNAL_SERVICE_AUTH_SECRET}" \
  "INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES=${INTERNAL_SERVICE_AUTH_ALLOWED_SERVICES}"
log "✓ Service env files written"

section "Compose Validation"
docker_compose config --quiet
log "✓ docker compose config"

section "Registry Auth"
echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USERNAME" --password-stdin
log "✓ Authenticated with GHCR"

section "Pull Images"
if [[ "$full_deploy" == true ]]; then
  docker_compose pull redis rabbitmq
fi
ensure_image_available "$API_GATEWAY_IMAGE" "api-gateway" "api-gateway"
ensure_image_available "$AUTH_SERVICE_IMAGE" "auth-service" "auth-service"
ensure_image_available "$HR_SERVICE_IMAGE" "hr-service" "hr-service"
ensure_image_available "$NOTIFICATION_SERVICE_IMAGE" "notification-service" "notification-service"
ensure_image_available "$SUBSCRIPTION_SERVICE_IMAGE" "subscription-service" "subscription-service"
ensure_image_available "$MARKETING_SERVICE_IMAGE" "marketing-service" "marketing-service"
ensure_image_available "$REINSURANCE_SERVICE_IMAGE" "reinsurance-service" "reinsurance-service"
ensure_image_available "$ACCOUNTING_SERVICE_IMAGE" "accounting-service" "accounting-service"
ensure_image_available "$INVENTORY_SERVICE_IMAGE" "inventory-service" "inventory-service"
ensure_image_available "$AI_SERVICE_IMAGE" "ai-service" "ai-service"
ensure_image_available "$NEXTJS_IMAGE" "nextjs-web" "nextjs-web"
log "✓ Required images available"

section "Runtime Env Preflight"
preflight_runtime_env "$API_GATEWAY_IMAGE" "${DEPLOY_PATH}/apps/api-gateway/.env.dev" "dist/config/runtime-env.js" "api-gateway"
preflight_runtime_env "$AUTH_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/auth-service/.env.dev" "dist/config/runtime-env.js" "auth-service"
preflight_runtime_env "$HR_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/hr-service/.env.dev" "dist/config/runtime-env.js" "hr-service"
preflight_runtime_env "$NOTIFICATION_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/notification-service/.env.dev" "dist/config/runtime-env.js" "notification-service"
preflight_runtime_env "$MARKETING_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/marketing-service/.env.dev" "dist/config/runtime-env.js" "marketing-service"
preflight_runtime_env "$REINSURANCE_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/reinsurance-service/.env.dev" "dist/config/runtime-env.js" "reinsurance-service"
preflight_runtime_env "$ACCOUNTING_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/accounting-service/.env.dev" "dist/config/runtime-env.js" "accounting-service"
preflight_runtime_env "$INVENTORY_SERVICE_IMAGE" "${DEPLOY_PATH}/apps/inventory-service/.env.dev" "dist/config/runtime-env.js" "inventory-service"
if [[ "$ai_live" == true || "$full_deploy" == true ]] || service_changed api-gateway; then
# Validate both ends and the key ID before either service is replaced.
docker run --rm --network none --env-file "${DEPLOY_PATH}/apps/api-gateway/.env.dev" \
  "$API_GATEWAY_IMAGE" node -e '
    let check = "runtime modules";
    try {
      const {devLivePilotEnabled, parseAiSigningConfig} = require("./dist/proxy/ai-request-integrity.js");
      check = "live mode";
      if (devLivePilotEnabled() !== (process.env.AI_DEV_LIVE_PILOT_ENABLED === "true"))
        throw Error();
      check = "signing configuration";
      if (parseAiSigningConfig(process.env).enabled !== devLivePilotEnabled()) throw Error();
    } catch {
      console.error("DEV Gateway AI preflight failed: " + check);
      process.exit(1);
    }' || die "DEV Gateway AI runtime preflight failed"
fi
if [[ "$replace_ai" == true ]]; then
docker run --rm --network none --env-file "${DEPLOY_PATH}/apps/ai-service/.env.dev" \
  -e "EXPECTED_AI_SIGNING_KEY_ID=${AI_REQUEST_SIGNING_KEY_ID:-}" "$AI_SERVICE_IMAGE" node -e '
    let check = "runtime modules";
    let ConfigurationError;
    try {
      const runtime = require("./dist/config/runtime-env.js");
      ConfigurationError = runtime.RuntimeConfigurationError;
      check = "runtime configuration";
      const c = runtime.parseRuntimeEnv(process.env);
      check = "feature boundaries";
      if (!c.AI_AUTHENTICATED_ROUTES_ENABLED || c.AI_ENABLED || c.AI_MOCK_ENABLED || c.AI_INTERNAL_DEMO_ENABLED) throw Error();
      if (c.AI_DEV_LIVE_PILOT_ENABLED) {
        check = "Gateway verification key binding";
        const keys = JSON.parse(c.AI_REQUEST_VERIFICATION_KEYS);
        if (!keys.some(key => key.id === process.env.EXPECTED_AI_SIGNING_KEY_ID)) throw Error();
        check = "disclosure and policy modules";
        const {listDevLiveGuidance} = require("./dist/inference/dev-live-guidance.js");
        const policy = c.AI_DEV_LIVE_PILOT_POLICY;
        check = "persistent hosted policy";
        if (policy.mode !== "persistent") throw Error();
        check = "approved envelope binding";
        const approved = listDevLiveGuidance();
        if (policy.entries.some(({entryId, envelopeSha256}) => !approved.some(
          entry => entry.binding.entryId === entryId && entry.envelopeSha256 === envelopeSha256
        ))) throw Error();
      } else if (Object.entries(c).some(([k,v])=>k.endsWith("_ENABLED")&&k!=="AI_AUTHENTICATED_ROUTES_ENABLED"&&v!==false)) {
        throw Error();
      }
    } catch (error) {
      const field = ConfigurationError && error instanceof ConfigurationError &&
        /^Invalid or missing AI runtime configuration: ([A-Z0-9_]+(?:\/[A-Za-z0-9_]+)*)$/.exec(error.message)?.[1];
      console.error("DEV AI preflight failed: " + check + (field ? " (" + field + ")" : ""));
      process.exit(1);
    }' || die "DEV AI service runtime preflight failed"
fi
log "✓ Runtime env validation passed"

section "Infrastructure Services"
if [[ "$full_deploy" == true ]]; then
  docker_compose up -d --no-build redis rabbitmq
fi
wait_for_container_health redis
wait_for_container_health rabbitmq
if [[ "$ai_live" == true ]]; then
  # Operations initializes the ACL and current epoch before the opt-in rollout.
  docker_compose run --rm --no-deps api-gateway node -e '
    const {createHmac}=require("node:crypto");
    const Redis=require("ioredis");
    const timer=setTimeout(() => process.exit(1), 5000);
    const check=async () => {
      const url=new URL(process.env.AI_ADMISSION_REDIS_URL);
      if (url.protocol !== "redis:" || url.hostname !== "ai-admission-redis" ||
          url.username !== "ai-admission" || !url.password || url.port !== "6379" || url.pathname !== "/0") throw Error();
      const key=Buffer.from(process.env.AI_ADMISSION_KEY_HMAC_SECRET,"base64");
      if (key.length !== 32 || key.toString("base64") !== process.env.AI_ADMISSION_KEY_HMAC_SECRET) throw Error();
      const redis=new Redis(url.toString(),{retryStrategy:()=>null,maxRetriesPerRequest:0});
      redis.on("error",()=>undefined);
      try {
        const server=await redis.info("server");
        const memory=await redis.info("memory");
        const version=Number(server.match(/redis_version:(\d+)\./)?.[1] ?? 0);
        const runId=server.match(/run_id:([a-f0-9]+)\r?\n/)?.[1];
        const tag=createHmac("sha256",key).update("workphelo.ai.admission.v1").digest("hex");
        if (version<7 || !runId || !/^maxmemory:67108864\r?$/m.test(memory) ||
            !/^maxmemory_policy:noeviction\r?$/m.test(memory) ||
            !/^aof_enabled:1\r?$/m.test(await redis.info("persistence")) ||
            await redis.get("ai:admission:v1:epoch") !== runId+":"+tag) throw Error();
      } finally { key.fill(0); redis.disconnect(); }
    };
    check().catch(()=>{process.exitCode=1;}).finally(()=>clearTimeout(timer));' \
    || die "DEV AI admission Redis is not ready"
  [[ "$DEV_AI_SHARED_DB_TARGET_SHA256" =~ ^[a-f0-9]{64}$ ]] || die "Missing shared DEV database binding"
  docker_compose run --rm --no-deps \
    -e DEV_AI_SHARED_DB_TARGET_SHA256="$DEV_AI_SHARED_DB_TARGET_SHA256" ai-service node -e '
    const {verifyDevSharedDatabase}=require("./dist/config/dev-shared-database-preflight.js");
    const timeout=setTimeout(()=>process.exit(1),8000);
    const { checkDevEgress } = require("./dist/config/dev-egress-gate");
    if (typeof checkDevEgress !== "function" || process.env.AI_DEV_EGRESS_GATE_PATH !== "/run/workphelo-ai-egress/ready")
      process.exit(1);
    verifyDevSharedDatabase(process.env.DATABASE_URL,process.env.DEV_AI_SHARED_DB_TARGET_SHA256,
      JSON.parse(process.env.AI_DEV_LIVE_PILOT_POLICY).tenantBeta === true)
      .catch(()=>{process.exitCode=1;}).finally(()=>clearTimeout(timeout));
  ' || die "Shared DEV AI database target, schema, or permissions are not ready"
fi
log "✓ Infrastructure services healthy"


section "Database Migrations"
verify_subscription_scaffold() {
  local phase="$1"
  local args=(run --rm --no-deps -T)
  if [[ "$erp_migration_mode" != verify && "$ai_live" != true && "$maintenance_off" != true ]]; then
    args+=(-e "DEV_ERP_DB_TARGET_SHA256=$DEV_ERP_DB_TARGET_SHA256")
  fi
  docker_compose "${args[@]}" \
    -e "DEV_ERP_MIGRATION_MODE=$erp_migration_mode" \
    -v "$DEPLOY_PATH/.github/scripts/dev-erp-migrations.cjs:/reviewed/dev-erp-migrations.cjs:ro" \
    -v "$DEPLOY_PATH/.github/scripts/dev-ai-shared-database-target.cjs:/reviewed/dev-ai-shared-database-target.cjs:ro" \
    -v "$DEPLOY_PATH/apps/subscription-service/prisma:/reviewed/subscription-prisma:ro" \
    auth-service node /reviewed/dev-erp-migrations.cjs --subscription-scaffold "$phase"
}

erp_services=(auth-service hr-service notification-service subscription-service marketing-service reinsurance-service accounting-service inventory-service)
if [[ "$ai_live" == true || "$maintenance_off" == true || "$erp_migration_mode" == verify ]]; then
  for service in "${erp_services[@]}"; do
    if [[ "$service" == subscription-service ]]; then
      verify_subscription_scaffold verify || die "DEV Subscription scaffold verification failed"
      continue
    fi
    if ! report_migration_status "$service" docker_compose run --rm --no-deps "$service" sh -c \
      "npx prisma@5.22.0 migrate status --schema /app/apps/$service/prisma/schema.prisma"; then
      die "DEV recovery cannot verify applied migrations for $service"
    fi
  done
  log "DEV verification: skipped database migrations"
else
  [[ "${DEV_ERP_DB_TARGET_SHA256:-}" =~ ^[a-f0-9]{64}$ ]] ||
    die "Missing DEV ERP database target binding"
  if [[ "$erp_migration_mode" == auto-first || "$erp_migration_mode" == auto-coordinated ]]; then
    [[ "$auth_seed" == false && "$hr_seed" == false ]] ||
      die "Guarded DEV migration requires both seeds disabled"
  fi
  # Check all histories before starting any writes. Each apply checks its own
  # history again, and the final phase verifies every service before rollout.
  for phase in preflight apply verify; do
    for service in "${erp_services[@]}"; do
      if [[ "$phase" == apply ]]; then
        if [[ "$erp_migration_mode" == auto-first && "$service" != auth-service ]]; then
          continue
        fi
        if [[ "$erp_migration_mode" == auto-coordinated &&
              "$service" != auth-service && "$service" != marketing-service ]]; then
          continue
        fi
      fi
      if [[ "$service" == subscription-service ]]; then
        verify_subscription_scaffold "$phase" || die "DEV Subscription scaffold $phase failed"
        continue
      fi
      if ! docker_compose run --rm --no-deps -T \
        -e DEV_ERP_DB_TARGET_SHA256="$DEV_ERP_DB_TARGET_SHA256" \
        -e DEV_ERP_MIGRATION_MODE="$erp_migration_mode" \
        -v "$DEPLOY_PATH/.github/scripts/dev-erp-migrations.cjs:/reviewed/dev-erp-migrations.cjs:ro" \
        -v "$DEPLOY_PATH/.github/scripts/dev-ai-shared-database-target.cjs:/reviewed/dev-ai-shared-database-target.cjs:ro" \
        "$service" node /reviewed/dev-erp-migrations.cjs "$service" "$phase"; then
        die "DEV ERP migration $phase failed for $service"
      fi
    done
  done
  log "✓ DEV ERP migrations verified"
fi

section "Deploy"
if [[ "$ai_live" == true ]]; then
  wait_for_container_health auth-service
  docker_compose up -d --no-deps --no-build ai-service ||
    die "DEV AI service rollout failed"
  bash "${DEPLOY_PATH}/.github/scripts/dev-ai-egress-control.sh" apply "$BUILD_SHA" ||
    die "DEV AI namespace firewall was not applied"
  wait_for_container_health ai-service
  docker_compose up -d --no-deps --no-build api-gateway ||
    die "DEV AI Gateway rollout failed"
elif [[ "$maintenance_off" == true ]]; then
  bash "${DEPLOY_PATH}/.github/scripts/dev-ai-egress-control.sh" stop "$BUILD_SHA" ||
    die "DEV AI independent egress stop could not be confirmed"
  docker_compose up -d --no-deps --no-build ai-service api-gateway
  for service in ai-service api-gateway; do
    wait_for_container_health "$service"
    docker_compose_exec "$service" node -e '
      if (process.env.DEPLOY_ENV !== "dev" || process.env.AI_DEV_LIVE_PILOT_ENABLED !== "false")
        process.exit(1);
    ' || die "DEV AI maintenance could not verify the running disabled service"
  done
  log "DEV AI maintenance verified healthy inference-off Gateway and AI"
elif [[ "$full_deploy" == true ]]; then
  if ! docker_compose up -d --remove-orphans --no-build; then
    print_compose_failure_diagnostics
    die "Docker Compose rollout failed"
  fi
elif (( ${#selected_services[@]} > 0 )); then
  log "Deploying selected DEV services: ${selected_services[*]}"
  docker_compose up -d --no-deps --no-build "${selected_services[@]}"
fi
if [[ "$replace_ai" == false ]]; then
  [[ "$(docker_compose ps -aq ai-service)" == "$previous_ai" ]] ||
    die "Ordinary DEV rollout changed the AI container"
  log "DEV AI container preserved without egress arming"
fi
log "✓ Compose rollout finished"

section "Container Health"
wait_for_container_health redis
wait_for_container_health rabbitmq
# Temporary DEV allowance for the blocking legacy permission backfill.
# Keep real health verification; remove after startup is refactored.
wait_for_container_health auth-service 900
wait_for_container_health hr-service
wait_for_container_health notification-service
wait_for_container_health subscription-service
wait_for_container_health marketing-service
wait_for_container_health reinsurance-service
wait_for_container_health accounting-service
wait_for_container_health inventory-service
if [[ "$replace_ai" == true ]]; then wait_for_container_health ai-service; fi
wait_for_container_health api-gateway
wait_for_container_health nextjs

section "Database Seed"
if [[ "$ai_live" == true || "$maintenance_off" == true ]]; then
  log "Guarded DEV AI rollout: skipped database seeds"
else
  if [[ "$auth_seed" == true ]]; then
    if docker_compose_exec \
      -e SUPER_ADMIN_EMAIL="${SUPER_ADMIN_EMAIL}" \
      -e SUPER_ADMIN_PASSWORD="${SUPER_ADMIN_PASSWORD}" \
      -e NODE_ENV=development \
      auth-service \
      node /app/apps/auth-service/dist/prisma/seed.js; then
      log "✓ Auth seed complete"
    else
      log "✗ Auth seed FAILED: database not seeded with super admin user"
      exit 1
    fi
  fi
  if [[ "$hr_seed" == true ]]; then
    if docker_compose_exec \
      -e NODE_ENV=development \
      hr-service \
      node /app/apps/hr-service/dist/prisma/seed.js; then
      log "✓ HR seed complete"
    else
      log "⚠ HR seed FAILED: demo employees not seeded (non-fatal)"
    fi
  fi
  if [[ "$auth_seed" == false && "$hr_seed" == false ]]; then
    log "DEV Auth and HR seeds disabled"
  fi
fi

section "Reachability"
wait_for_http_ok "dev auth-service" "http://127.0.0.1:4001/health"
wait_for_http_ok "dev hr-service" "http://127.0.0.1:4002/health"
wait_for_http_ok "dev notification-service" "http://127.0.0.1:4004/api/health"
wait_for_http_ok "dev subscription-service" "http://127.0.0.1:4005/api/health"
wait_for_http_ok "dev marketing-service" "http://127.0.0.1:4006/api/health"
wait_for_http_ok "dev reinsurance-service" "http://127.0.0.1:4007/api/health"
wait_for_http_ok "dev accounting-service" "http://127.0.0.1:4008/api/health"
wait_for_http_ok "dev inventory-service" "http://127.0.0.1:4009/api/health"
if [[ "$replace_ai" == true ]]; then
# AI is not host-published. Inspect internal probes from its own container.
docker_compose_exec ai-service node -e 'Promise.all(["health","ready"].map(async p=>{const r=await fetch("http://127.0.0.1:4011/api/"+p,{signal:AbortSignal.timeout(2000)});const b=await r.json();if(!r.ok||b.service!=="ai-service"||(p==="ready"&&b.inferenceAvailable!==false))throw Error("AI probe failed");})).catch(()=>process.exit(1));'
fi
wait_for_http_ok "dev api-gateway" "http://127.0.0.1:4010/health"
wait_for_http_ok "dev reinsurance via gateway" "http://127.0.0.1:4010/api/v1/operations/reinsurance/health"
wait_for_http_ok "dev accounting via gateway" "http://127.0.0.1:4010/api/v1/accounting/health"
wait_for_http_ok "dev inventory via gateway" "http://127.0.0.1:4010/api/v1/operations/inventory/health"
wait_for_http_ok "dev nextjs" "http://127.0.0.1:3000/health"

record_successful_deploy_images

section "Container Status"
docker_compose ps

if [[ "$ai_live" == false ]]; then
  post_deploy_capacity_maintenance
fi

log ""
log "✓ Dev deployment complete at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Safe logs command:"
log "  docker compose --project-name ${COMPOSE_PROJECT_NAME} --env-file ${COMPOSE_ENV_FILE} -f ${COMPOSE_FILE} logs --tail 200 <service>"
