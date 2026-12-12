const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { databaseTarget, routingIdentity } = require('./dev-ai-shared-database-target.cjs');
const { PrismaClient } = require('/app/apps/auth-service/prisma/generated/client');

const names = [
  '20261118120000_add_ai_persistence_foundation',
  '20261118150000_add_ai_request_nonce_replay',
  '20261125120000_ai_shared_resource_safeguards',
  '20261126120000_ai_internal_demo_reply',
  '20261208140000_ai_dev_live_pilot',
  '20261211220000_ai_dev_tenant_beta',
];
const expected = process.env.DEV_AI_SHARED_DB_TARGET_SHA256;
const migrationDirectory = join(__dirname, 'prisma/migrations');

function historyIsExpected(rows) {
  return rows.every(
    (row, index) =>
      row.migration_name === names[index] &&
      row.finished_at !== null &&
      row.rolled_back_at === null &&
      row.checksum ===
        createHash('sha256')
          .update(readFileSync(join(migrationDirectory, names[index], 'migration.sql')))
          .digest('hex'),
  );
}

let phase = 'configuration';
async function inspect(tx, requireComplete, url) {
  phase = 'database or migration role identity';
  const [identity] = await tx.$queryRaw`
    SELECT current_database() AS db, current_user AS role, current_schema() AS connection_schema
  `;
  if (
    identity.role !== 'ai_dev_migrator' ||
    (identity.connection_schema !== 'ai' && identity.connection_schema !== null) ||
    decodeURIComponent(url.pathname.slice(1)) !== identity.db
  )
    throw new Error();
  phase = 'role restrictions';
  const [safe] = await tx.$queryRaw`
    SELECT NOT (
      (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
        FROM pg_roles WHERE rolname = current_user)
      OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON m.member = r.oid
                 WHERE r.rolname = current_user)
      OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspname NOT IN ('ai','information_schema')
                 AND left(n.nspname, 3) <> 'pg_' AND has_schema_privilege(n.oid, 'CREATE'))
      OR EXISTS (
        SELECT FROM pg_namespace n JOIN pg_class c ON c.relnamespace = n.oid
        WHERE n.nspname NOT IN ('ai','information_schema') AND left(n.nspname, 3) <> 'pg_'
          AND c.relkind IN ('r','p','v','m','f') AND has_schema_privilege(n.oid, 'USAGE')
          AND (has_table_privilege(c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
               OR has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE'))
      )
      OR EXISTS (
        SELECT FROM pg_namespace n JOIN pg_proc p ON p.pronamespace = n.oid
        WHERE n.nspname NOT IN ('ai','information_schema') AND left(n.nspname, 3) <> 'pg_'
          AND p.prosecdef AND has_schema_privilege(n.oid, 'USAGE')
          AND has_function_privilege(p.oid, 'EXECUTE')
      )
    ) AS ok
  `;
  if (safe.ok !== true) throw new Error();
  const [runtime] = await tx.$queryRaw`
    SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'pilot_app' AND rolcanlogin
      AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
      AND NOT EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON m.member = r.oid
                      WHERE r.rolname = 'pilot_app') AS exists
  `;
  if (runtime.exists !== true) throw new Error();
  phase = 'schema ownership';
  const [state] = await tx.$queryRaw`
    SELECT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'ai') AS ai_exists,
      EXISTS (SELECT FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner
              WHERE n.nspname = 'ai' AND r.rolname = current_user) AS ai_owned,
      to_regclass('ai."_prisma_migrations"') IS NOT NULL AS has_history,
      NOT EXISTS (SELECT FROM pg_namespace n JOIN pg_class c ON c.relnamespace = n.oid
                  WHERE n.nspname = 'ai') AND
        NOT EXISTS (SELECT FROM pg_namespace n JOIN pg_proc p ON p.pronamespace = n.oid
                    WHERE n.nspname = 'ai') AND
        NOT EXISTS (SELECT FROM pg_namespace n JOIN pg_type t ON t.typnamespace = n.oid
                    WHERE n.nspname = 'ai') AS ai_empty
  `;
  if (state.ai_exists && !state.ai_owned) throw new Error();
  if (!state.has_history) {
    if (requireComplete || !state.ai_empty) throw new Error();
    return 0;
  }
  phase = 'migration history or checksums';
  const rows = await tx.$queryRaw`
    SELECT migration_name, checksum, finished_at, rolled_back_at FROM ai."_prisma_migrations"
    ORDER BY migration_name
  `;
  if (!historyIsExpected(rows) || (requireComplete && rows.length !== names.length))
    throw new Error();
  return rows.length;
}

async function main() {
  const actualNames = readdirSync(migrationDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (JSON.stringify(actualNames) !== JSON.stringify(names)) throw new Error();
  const url = new URL(process.env.DATABASE_URL);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    routingIdentity(url).role !== 'ai_dev_migrator' ||
    url.searchParams.getAll('schema').length !== 1 ||
    url.searchParams.get('schema') !== 'ai' ||
    [...url.searchParams.keys()].some(
      (key) =>
        !['schema', 'sslmode', 'sslcert', 'sslaccept', 'connect_timeout', 'pool_timeout'].includes(
          key,
        ),
    ) ||
    databaseTarget(url.toString()) !== expected
  )
    throw new Error();

  const action = process.argv[2];
  if (!['check', 'grant', 'verify', 'preflight'].includes(action)) throw new Error();
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try {
    phase = 'authenticated connection';
    const count = await db.$transaction(
      async (tx) => {
        if (action !== 'grant') await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const applied = await inspect(tx, ['grant', 'verify'].includes(action), url);
        if (action === 'preflight' && applied !== 5) throw new Error();
        if (action === 'grant') {
          await tx.$executeRaw`GRANT USAGE ON SCHEMA ai TO pilot_app`;
          await tx.$executeRaw`
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
            ai."AiConversation", ai."AiConversationMessage", ai."AiSubmissionReceipt",
            ai."AiRequestNonce", ai."AiTenantUsage", ai."AiOwnerUsage",
            ai."AiConversationUsage", ai."AiExecutionSlot" TO pilot_app
        `;
          await tx.$executeRaw`GRANT SELECT, INSERT ON ai."AiDevPilotAttempt" TO pilot_app`;
          await tx.$executeRaw`GRANT SELECT ON ai."AiDevTenantEnrollment" TO pilot_app`;
          await tx.$executeRaw`GRANT SELECT, INSERT ON ai."AiDevTenantReservation" TO pilot_app`;
          await tx.$executeRaw`
          GRANT UPDATE ("completedAt", "inputTokens", "outputTokens", "providerRequestId", "providerResponseId")
          ON ai."AiDevPilotAttempt" TO pilot_app
        `;
        }
        return applied;
      },
      { timeout: 10000 },
    );
    console.log(`AI migrations verified: ${count}/${names.length} (${action})`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  const safeCodes = new Set([
    'P1000',
    'P1001',
    'P1002',
    'P1003',
    'P1010',
    'P1011',
    'P1013',
    'P1017',
    '28000',
    '28P01',
    '42501',
  ]);
  const code = [error?.meta?.code, error?.errorCode, error?.code].find((value) =>
    safeCodes.has(value),
  );
  console.error(
    'Dedicated AI migration check failed at ' + phase + (code ? ' (' + code + ').' : '.'),
  );
  process.exitCode = 1;
});
