'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { appendFileSync, existsSync, readFileSync, readdirSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { bindAiConnection, databaseTarget } = require('./dev-ai-shared-database-target.cjs');

const firstMigration = '20261212100000_add_analytics_reports';
const firstChecksum = '1ddbf9885992c77cd10d2b5ea9efe935a33f607d7b60d0f8de6d0a9ae4ae5562';

const schemas = {
  'auth-service': 'w_auth',
  'hr-service': 'hr',
  'notification-service': 'notify',
  'subscription-service': 'billing',
  'marketing-service': 'marketing',
  'reinsurance-service': 'reinsurance',
  'accounting-service': 'accounting',
  'inventory-service': 'inventory',
};

function reject(category) {
  throw new Error(category);
}

function verifySharedDevTarget(env) {
  // The independently provisioned AI runtime connection must reference the
  // same endpoint, database and pooler project with its own restricted role.
  bindAiConnection(env.DATABASE_URL, env.DEV_AI_DATABASE_URL, 'pilot_app');
  return databaseTarget(env.DATABASE_URL);
}

function validateTarget(service, env) {
  const schema = Object.hasOwn(schemas, service) && schemas[service];
  if (!schema || env.DEPLOY_ENV !== 'dev') reject('invalid-service-or-environment');
  const expected = env.DEV_ERP_DB_TARGET_SHA256;
  let url;
  try {
    url = new URL(env.DATABASE_URL);
    if (
      !/^[a-f0-9]{64}$/.test(expected) ||
      url.hash ||
      [...url.searchParams.keys()].some((key) =>
        /^(host|hostaddr|port|dbname|database|user|options|service)$/i.test(key),
      ) ||
      databaseTarget(url.href) !== expected
    )
      reject('database-target-mismatch');
  } catch {
    reject('database-target-mismatch');
  }
  const selectors = url.searchParams.getAll('schema');
  // Subscription historically routes its models to billing, with Prisma's
  // migration history in the URL's default schema (public when omitted).
  if (
    service === 'subscription-service' &&
    (selectors.length === 0 || (selectors.length === 1 && selectors[0] === 'public'))
  )
    return { schema, ledgerSchema: 'public', database: decodeURIComponent(url.pathname.slice(1)) };
  if (selectors.length !== 1 || selectors[0] !== schema) reject('schema-target-mismatch');
  return { schema, ledgerSchema: schema, database: decodeURIComponent(url.pathname.slice(1)) };
}

function readPackage(directory) {
  const migrations = join(directory, 'prisma/migrations');
  const hash = (contents) => createHash('sha256').update(contents).digest('hex');
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort()
    .map((name) => {
      if (!/^[0-9]{14}_[a-zA-Z0-9_-]{1,100}$/.test(name)) reject('invalid-packaged-migration');
      const sql = readFileSync(join(migrations, name, 'migration.sql'));
      const lf = sql.toString('utf8').replace(/\r\n/g, '\n');
      const checksum = hash(sql);
      return {
        name,
        checksum,
        checksums: new Set([checksum, hash(lf), hash(lf.replace(/\n/g, '\r\n'))]),
      };
    });
}

function pendingCount(packaged, ledger) {
  if (!packaged.length) reject('empty-migration-package');
  const applied = new Map();
  for (const row of ledger) {
    if (!row.finished && !row.rolled_back) reject('incomplete-migration-history');
    if (row.rolled_back) continue;
    if (applied.has(row.migration_name)) reject('duplicate-migration-history');
    applied.set(row.migration_name, row.checksum);
  }
  // A name outside the applied prefix would allow older migrations to run
  // after newer ones, even when Prisma considers the history deployable.
  const prefix = packaged.slice(0, applied.size);
  if (prefix.length !== applied.size || prefix.some(({ name }) => !applied.has(name)))
    reject('divergent-migration-history');
  if (ledger.some((row) => !packaged.some(({ name }) => name === row.migration_name)))
    reject('divergent-migration-history');
  if (prefix.some(({ name, checksums }) => !checksums.has(applied.get(name))))
    reject('migration-checksum-mismatch');
  return packaged.length - applied.size;
}

function assertFirstHistory(service, action, packaged, ledger, pending) {
  if (service !== 'auth-service') {
    if (pending !== 0) reject('unexpected-first-rollout-pending-migrations');
    return;
  }
  const verified = action === 'verify';
  if (
    packaged.length !== 36 ||
    packaged[35].name !== firstMigration ||
    ledger.length !== (verified ? 36 : 35) ||
    ledger.some((row) => !row.finished || row.rolled_back) ||
    pending !== (verified ? 0 : 1)
  )
    reject('unexpected-first-rollout-auth-history');
  if (packaged[35].checksum !== firstChecksum) reject('first-rollout-auth-checksum-mismatch');
}

async function inspectDatabase(client, target, packaged, firstRollout) {
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [facts] = await tx.$queryRaw`
      SELECT current_database()::text AS database, current_schema()::text AS schema,
        current_setting('transaction_read_only') = 'on' AS read_only,
        to_regnamespace(${target.schema}) IS NOT NULL AS owned_schema_exists
    `;
      if (
        !facts?.read_only ||
        facts.database !== target.database ||
        facts.schema !== target.ledgerSchema ||
        !facts.owned_schema_exists
      )
        reject('database-identity-or-schema-unverified');

      // This identifier comes exclusively from the fixed service/schema map.
      const entries = await tx.$queryRawUnsafe(
        'SELECT migration_name, checksum, finished_at IS NOT NULL AS finished, ' +
          'rolled_back_at IS NOT NULL AS rolled_back FROM "' +
          target.ledgerSchema +
          '"."_prisma_migrations" LIMIT 1001',
      );
      if (entries.length > 1000) reject('migration-history-limit-exceeded');
      const pending = pendingCount(packaged, entries);
      if (firstRollout) {
        const { service, action } = firstRollout;
        assertFirstHistory(service, action, packaged, entries, pending);
        if (service === 'auth-service') {
          const [objects] = await tx.$queryRaw`
            WITH analytics AS (
              SELECT to_regclass('w_auth."AnalyticsReport"') AS report,
                to_regclass('w_auth."AnalyticsReport_pkey"') AS primary_key,
                to_regclass('w_auth."AnalyticsReport_tenantId_name_key"') AS tenant_name,
                to_regclass('w_auth."AnalyticsReport_tenantId_updatedAt_idx"') AS tenant_updated
            )
            SELECT report IS NULL AND primary_key IS NULL
                AND tenant_name IS NULL AND tenant_updated IS NULL AS absent,
              EXISTS (SELECT 1 FROM pg_class WHERE oid = report AND relkind = 'r')
              AND (SELECT count(*) = 3 FROM pg_index
                WHERE indrelid = report AND indisvalid AND indisready
                AND ((indexrelid = primary_key AND indisprimary)
                  OR (indexrelid = tenant_name AND indisunique AND NOT indisprimary)
                  OR (indexrelid = tenant_updated AND NOT indisunique))) AS installed
            FROM analytics
          `;
          if (!(action === 'verify' ? objects?.installed : objects?.absent))
            reject('unexpected-first-rollout-analytics-objects');
        }
      }
      return pending;
    },
    { maxWait: 4000, timeout: 12000 },
  );
}

function runCli(cli, schemaPath, args, category, timeout) {
  const result = spawnSync(process.execPath, [cli, 'migrate', ...args, '--schema', schemaPath], {
    stdio: 'ignore',
    timeout,
    killSignal: 'SIGKILL',
  });
  if (result.status !== 0) reject(category);
}


// Subscription is an intentionally model-free scaffold. Use the already-generated
// Auth Prisma Client solely for read-only catalog validation; never run Prisma
// migrations or generate a placeholder client for Subscription.
const subscriptionSchema = "generator client {\n  provider        = \"prisma-client-js\"\n  previewFeatures = [\"multiSchema\"]\n}\n\ndatasource db {\n  provider = \"postgresql\"\n  url      = env(\"DATABASE_URL\")\n  schemas  = [\"billing\"]\n}\n";
const subscriptionSchemaPath = '/reviewed/subscription-prisma/schema.prisma';

function assertSubscriptionScaffoldFiles() {
  if (readFileSync(subscriptionSchemaPath, 'utf8') !== subscriptionSchema ||
      existsSync('/reviewed/subscription-prisma/migrations'))
    reject('unexpected-subscription-scaffold-files');
}

async function inspectSubscriptionDatabase(client, target) {
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [facts] = await tx.$queryRaw`
      SELECT current_database()::text AS database,
        current_schema()::text AS schema,
        current_setting('transaction_read_only') = 'on' AS read_only,
        to_regnamespace('billing') IS NOT NULL AS billing_exists,
        to_regclass('public._prisma_migrations') IS NOT NULL AS public_ledger_exists,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'billing') AS relations,
        (SELECT count(*)::int FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'billing') AS types,
        (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'billing') AS functions
    `;
    if (!facts?.read_only || facts.database !== target.database ||
        facts.schema !== target.ledgerSchema || !facts.billing_exists ||
        !facts.public_ledger_exists || facts.relations !== 0 ||
        facts.types !== 0 || facts.functions !== 0)
      reject('unexpected-subscription-database-state');
    const ledger = await tx.$queryRawUnsafe(
      'SELECT migration_name, finished_at IS NOT NULL AS finished, ' +
      'rolled_back_at IS NOT NULL AS rolled_back FROM "public"."_prisma_migrations" LIMIT 2',
    );
    if (ledger.length !== 1 ||
        ledger[0].migration_name !== '20260924160000_add_marketing_crm_settings_foundation' ||
        !ledger[0].finished || ledger[0].rolled_back)
      reject('unexpected-subscription-public-ledger');
  }, { maxWait: 4000, timeout: 12000 });
}

async function verifySubscriptionScaffold(phase) {
  if (!['preflight', 'apply', 'verify'].includes(phase))
    reject('invalid-service-or-environment');
  assertSubscriptionScaffoldFiles();
  const env = { ...process.env };
  // A read-only verify rollout receives no external digest. An automatic
  // migration rollout must still have the independently verified digest.
  if (env.DEV_ERP_MIGRATION_MODE === 'verify' && !env.DEV_ERP_DB_TARGET_SHA256)
    env.DEV_ERP_DB_TARGET_SHA256 = databaseTarget(env.DATABASE_URL);
  const target = validateTarget('auth-service', env);
  const { PrismaClient } = require('/app/apps/auth-service/prisma/generated/client');
  const client = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try { await inspectSubscriptionDatabase(client, target); }
  finally { await client.$disconnect(); }
  console.log('dev_erp_migration service=subscription-service phase=' + phase +
    ' pending_before=0 scaffold_verified=true');
}

async function main(service, action) {
  const target = validateTarget(service, process.env);
  if (!['preflight', 'apply', 'verify'].includes(action)) reject('invalid-service-or-environment');
  const directory = join('/app/apps', service);
  const schemaPath = join(directory, 'prisma/schema.prisma');
  const schemaFile = readFileSync(schemaPath, 'utf8');
  const datasource = /^datasource db \{([^}]*)\}/m.exec(schemaFile)?.[1] || '';
  if (
    !/provider\s*=\s*"postgresql"/.test(datasource) ||
    !/\burl\s*=\s*env\("DATABASE_URL"\)/.test(datasource) ||
    /\bdirectUrl\b/.test(datasource) ||
    !new RegExp('schemas\\s*=\\s*\\[\\s*"' + target.schema + '"\\s*\\]').test(datasource)
  )
    reject('schema-target-mismatch');

  const fromImage = createRequire(schemaPath);
  const prismaPackage = fromImage.resolve('prisma/package.json');
  const cli = join(prismaPackage, '../build/index.js');
  if (fromImage(prismaPackage).version !== '5.22.0' || !existsSync(cli))
    reject('packaged-prisma-unavailable');
  const clientPath =
    service === 'subscription-service'
      ? '@prisma/client'
      : join(directory, 'prisma/generated/client');
  const { PrismaClient } = fromImage(clientPath);
  const client = new PrismaClient({ log: [], errorFormat: 'minimal' });
  const firstRollout =
    process.env.DEV_ERP_MIGRATION_MODE === 'auto-first' ? { service, action } : undefined;
  let pending;
  try {
    pending = await inspectDatabase(client, target, readPackage(directory), firstRollout);
  } finally {
    await client.$disconnect();
  }
  if (action === 'preflight')
    runCli(cli, schemaPath, ['status', '--help'], 'packaged-prisma-unavailable', 15000);
  if (action === 'apply' && pending > 0)
    runCli(cli, schemaPath, ['deploy'], 'migration-deploy-failed', 300000);
  if (action === 'verify') {
    if (pending !== 0) reject('migration-status-failed');
    runCli(cli, schemaPath, ['status'], 'migration-status-failed', 60000);
  }
  console.log(
    'dev_erp_migration service=' + service + ' phase=' + action + ' pending_before=' + pending,
  );
}

if (require.main === module) {
  const safe = new Set([
    'invalid-service-or-environment',
    'database-target-mismatch',
    'schema-target-mismatch',
    'invalid-packaged-migration',
    'empty-migration-package',
    'incomplete-migration-history',
    'duplicate-migration-history',
    'divergent-migration-history',
    'migration-checksum-mismatch',
    'database-identity-or-schema-unverified',
    'migration-history-limit-exceeded',
    'packaged-prisma-unavailable',
    'migration-deploy-failed',
    'migration-status-failed',
    'unexpected-subscription-scaffold-files',
    'unexpected-subscription-database-state',
    'unexpected-subscription-public-ledger',
    'unexpected-first-rollout-pending-migrations',
    'unexpected-first-rollout-auth-history',
    'first-rollout-auth-checksum-mismatch',
    'unexpected-first-rollout-analytics-objects',
  ]);
  if (process.argv.length === 3 && process.argv[2] === '--verify-shared-target') {
    try {
      const target = verifySharedDevTarget(process.env);
      appendFileSync(process.env.GITHUB_OUTPUT, 'target_sha256=' + target + '\n');
      console.log('DEV ERP shared database target verified');
    } catch {
      console.error('DEV ERP shared database target verification failed');
      process.exitCode = 1;
    }
  } else {
    (process.argv[2] === '--subscription-scaffold' && process.argv.length === 4
      ? verifySubscriptionScaffold(process.argv[3])
      : main(process.argv[2], process.argv[3])).catch((error) => {
      console.error(
        'DEV ERP migration failed: ' +
          (safe.has(error.message) ? error.message : 'migration-preflight-unverified'),
      );
      process.exitCode = 1;
    });
  }
}

module.exports = { validateTarget, readPackage, pendingCount, inspectDatabase,
  inspectSubscriptionDatabase, assertSubscriptionScaffoldFiles };
