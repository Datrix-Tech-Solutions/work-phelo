'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { databaseTarget } = require('./dev-ai-shared-database-target.cjs');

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
      return { name, checksums: new Set([hash(sql), hash(lf), hash(lf.replace(/\n/g, '\r\n'))]) };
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

async function inspectDatabase(client, target, packaged) {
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
      return pendingCount(packaged, entries);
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
  let pending;
  try {
    pending = await inspectDatabase(client, target, readPackage(directory));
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
  ]);
  main(process.argv[2], process.argv[3]).catch((error) => {
    console.error(
      'DEV ERP migration failed: ' +
        (safe.has(error.message) ? error.message : 'migration-preflight-unverified'),
    );
    process.exitCode = 1;
  });
}

module.exports = { validateTarget, readPackage, pendingCount, inspectDatabase };
