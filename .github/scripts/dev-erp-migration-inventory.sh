#!/usr/bin/env bash
set +x
set -euo pipefail

deploy_path=/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo
network=workphelo-dev-network
inventory_hr_checksums() (
  local repo tag pin staged tag_id pin_id output
  hr_unverified() { printf 'hr_checksum_inventory=NOT_VERIFIED reason=%s\n' "$1"; exit 1; }

  [[ "${HR_CANDIDATE_SHA:-}" =~ ^[a-f0-9]{40}$ &&
     "${HR_CANDIDATE_DIGEST:-}" =~ ^sha256:[a-f0-9]{64}$ ]] || hr_unverified invalid-pin
  repo=ghcr.io/datrix-tech-solutions/work-phelo/hr-service
  tag="$repo:$HR_CANDIDATE_SHA"
  pin="$repo@$HR_CANDIDATE_DIGEST"
  staged=$(read_env_value "$deploy_path/.compose.dev.env" HR_SERVICE_IMAGE 2>/dev/null) ||
    hr_unverified staged-image-unavailable
  [[ "$staged" == "$tag" || "$staged" == "$pin" ]] || hr_unverified staged-image-mismatch
  tag_id=$(timeout 4s docker image inspect --format '{{.Id}}' "$tag" 2>/dev/null) ||
    hr_unverified local-tag-unavailable
  pin_id=$(timeout 4s docker image inspect --format '{{.Id}}' "$pin" 2>/dev/null) ||
    hr_unverified local-digest-unavailable
  [[ "$pin_id" =~ ^sha256:[a-f0-9]{64}$ && "$tag_id" == "$pin_id" ]] ||
    hr_unverified local-digest-mismatch
  [[ "$(timeout 4s docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$network" 2>/dev/null)" == workphelo-dev ]] ||
    hr_unverified network-unverified

  DATABASE_URL=$(read_env_value "$deploy_path/apps/hr-service/.env.dev" DATABASE_URL 2>/dev/null) ||
    hr_unverified database-url-unavailable
  case "$DATABASE_URL" in
    postgres://*|postgresql://*) ;;
    *) hr_unverified database-url-invalid;;
  esac
  export DATABASE_URL
  printf 'hr_checksum_image revision=%s digest=%s id=%s\n' "$HR_CANDIDATE_SHA" "$HR_CANDIDATE_DIGEST" "$pin_id"

  output=$(timeout 20s docker run --rm --pull never --read-only --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m \
    --network "$network" --env DATABASE_URL --env NODE_ENV=production \
    --workdir /app/apps/hr-service --interactive --entrypoint node "$pin_id" 2>/dev/null <<'HR_CHECKSUM_WORKER'
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { PrismaClient } = require('/app/apps/hr-service/prisma/generated/client');
const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
const validName = /^[0-9]{14}_[a-zA-Z0-9_-]{1,100}$/;
const validChecksum = /^[a-f0-9]{64}$/;
const digest = (contents) => createHash('sha256').update(contents).digest('hex');

async function inspect() {
  const url = new URL(process.env.DATABASE_URL);
  if (url.searchParams.getAll('schema').join(',') !== 'hr') throw Error();
  const directory = 'prisma/migrations';
  const names = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  if (!names.length || names.length > 1000 || names.some((name) => !validName.test(name))) throw Error();
  const packaged = new Map(names.map((name) => {
    const bytes = readFileSync(directory + '/' + name + '/migration.sql');
    const lf = bytes.toString('utf8').replace(/\r\n/g, '\n');
    return [name, { exact: digest(bytes), lf: digest(lf), crlf: digest(lf.replace(/\n/g, '\r\n')) }];
  }));
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [identity] = await tx.$queryRaw`
      SELECT current_setting('transaction_read_only') = 'on' AS read_only,
        current_schema() = 'hr' AS expected_schema, current_database()::text AS database
    `;
    if (!identity?.read_only || !identity.expected_schema ||
        identity.database !== decodeURIComponent(url.pathname.slice(1))) throw Error();
    const ledger = await tx.$queryRaw`
      SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
        rolled_back_at IS NOT NULL AS rolled_back
      FROM "hr"."_prisma_migrations" ORDER BY migration_name, id LIMIT 1001
    `;
    if (ledger.length > 1000 || ledger.some((row) =>
      !validName.test(row.migration_name) || !validChecksum.test(row.checksum))) throw Error();
    const [catalog] = await tx.$queryRaw`
      WITH expected_indexes(table_name, index_name, is_unique) AS (
        VALUES ('CompanyAgreementVersion', 'CompanyAgreementVersion_pkey', true),
          ('CompanyAgreementVersion', 'CompanyAgreementVersion_tenantId_agreementId_version_key', true),
          ('CompanyAgreementVersion', 'CompanyAgreementVersion_tenantId_agreementHash_key', true),
          ('CompanyAgreementVersion', 'CompanyAgreementVersion_tenantId_agreementId_idx', false),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_pkey', true),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_tenantId_versionId_employeeId_key', true),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_tenantId_employeeId_status_idx', false),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_tenantId_agreementId_status_idx', false),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_tenantId_versionId_status_idx', false),
          ('CompanyAgreement', 'CompanyAgreement_tenantId_state_idx', false),
          ('CompanyAgreement', 'CompanyAgreement_tenantId_activeVersionId_idx', false)
      ), expected_fks(table_name, constraint_name, target_name) AS (
        VALUES ('CompanyAgreementVersion', 'CompanyAgreementVersion_agreementId_fkey', 'CompanyAgreement'),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_agreementId_fkey', 'CompanyAgreement'),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_versionId_fkey', 'CompanyAgreementVersion'),
          ('CompanyAgreementSignature', 'CompanyAgreementSignature_employeeId_fkey', 'Employee')
      )
      SELECT
        to_regclass('hr."Employee"') IS NOT NULL
          AND to_regtype('hr."EmploymentType"') IS NOT NULL AS initial_schema,
        to_regclass('hr."CompanyAgreementVersion"') IS NOT NULL
          AND to_regclass('hr."CompanyAgreementSignature"') IS NOT NULL
          AND to_regtype('hr."CompanyAgreementState"') IS NOT NULL
          AND to_regtype('hr."CompanyAgreementSignatureStatus"') IS NOT NULL
          AND to_regtype('hr."CompanyAgreementSignatureType"') IS NOT NULL
          AND (SELECT count(*) = 4 FROM pg_catalog.pg_attribute
            WHERE attrelid = to_regclass('hr."CompanyAgreement"') AND NOT attisdropped
            AND attname IN ('isRequired', 'documentUrl', 'state', 'activeVersionId')) AS agreement_objects,
        (SELECT count(*) = 11 FROM expected_indexes e JOIN pg_catalog.pg_index i
          ON i.indrelid = to_regclass(format('hr.%I', e.table_name))
          AND i.indexrelid = to_regclass(format('hr.%I', e.index_name))
          AND i.indisvalid AND i.indisready AND i.indisunique = e.is_unique
          AND i.indisprimary = (e.index_name LIKE '%_pkey')) AS agreement_indexes,
        (SELECT count(*) = 4 FROM expected_fks e JOIN pg_catalog.pg_constraint c
          ON c.conrelid = to_regclass(format('hr.%I', e.table_name))
          AND c.confrelid = to_regclass(format('hr.%I', e.target_name))
          AND c.conname = e.constraint_name AND c.contype = 'f' AND c.convalidated
          AND c.confupdtype = 'c' AND c.confdeltype = 'c') AS agreement_fks
    `;
    const completed = ledger.filter((row) => row.finished && !row.rolled_back);
    const completedSet = new Set(completed.map((row) => row.migration_name));
    const lines = ['hr_checksum_read_only=PASS'];
    for (const [key, value] of Object.entries(catalog)) {
      lines.push('hr_checksum_catalog field=' + key + ' result=' + (value === true ? 'PASS' : 'FAIL'));
    }
    let mismatches = 0;
    let lineEndings = 0;
    for (const { migration_name: name, checksum: stored } of completed) {
      const sql = packaged.get(name);
      if (sql?.exact === stored) continue;
      const equivalent = sql && (sql.lf === stored || sql.crlf === stored);
      if (equivalent) lineEndings++;
      else mismatches++;
      lines.push('hr_checksum_row migration=' + name + ' result=' +
        (equivalent ? 'LINE_ENDINGS' : sql ? 'MISMATCH' : 'MISSING_PACKAGE') +
        ' stored=' + stored + ' packaged=' + (sql?.exact ?? 'ABSENT'));
    }
    lines.push('hr_checksum_summary completed=' + completed.length + ' packaged=' + names.length +
      ' mismatches=' + mismatches + ' line_endings=' + lineEndings +
      ' duplicate=' + (completed.length - completedSet.size) +
      ' pending=' + names.filter((name) => !completedSet.has(name)).length +
      ' incomplete=' + ledger.filter((row) => !row.finished && !row.rolled_back).length +
      ' rolled_back=' + ledger.filter((row) => row.rolled_back).length);
    return lines;
  }, { maxWait: 3000, timeout: 12000 });
}
inspect().then((lines) => console.log(lines.join('\n')), () => { process.exitCode = 1; })
  .finally(() => db.$disconnect());
HR_CHECKSUM_WORKER
  ) || hr_unverified catalog-or-ledger-query
  local summary=false line
  while IFS= read -r line; do
    if [[ "$line" == hr_checksum_read_only=PASS ||
          "$line" =~ ^hr_checksum_catalog\ field=(initial_schema|agreement_objects|agreement_indexes|agreement_fks)\ result=(PASS|FAIL)$ ||
          "$line" =~ ^hr_checksum_row\ migration=[0-9]{14}_[a-zA-Z0-9_-]{1,100}\ result=(LINE_ENDINGS|MISMATCH|MISSING_PACKAGE)\ stored=[a-f0-9]{64}\ packaged=([a-f0-9]{64}|ABSENT)$ ]]; then
      printf '%s\n' "$line"
    elif [[ "$line" =~ ^hr_checksum_summary\ completed=[0-9]{1,4}\ packaged=[0-9]{1,4}\ mismatches=[0-9]{1,4}\ line_endings=[0-9]{1,4}\ duplicate=[0-9]{1,4}\ pending=[0-9]{1,4}\ incomplete=[0-9]{1,4}\ rolled_back=[0-9]{1,4}$ ]]; then
      printf '%s\n' "$line"
      summary=true
    fi
  done <<< "$output"
  [[ "$summary" == true ]] || hr_unverified incomplete-evidence
)

if [[ -n "${HR_CANDIDATE_SHA:-}${HR_CANDIDATE_DIGEST:-}" ]]; then
  inventory_hr_checksums
  exit
fi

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
