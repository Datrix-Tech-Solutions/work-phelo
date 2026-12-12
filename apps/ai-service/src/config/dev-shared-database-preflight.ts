import { createHash } from 'node:crypto';
import { requireLegacyDevState } from '../persistence/dev-tenant-beta';
import { createAiClient } from '../persistence/ai-database.service';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const options = new Set([
  'schema',
  'sslmode',
  'sslcert',
  'sslaccept',
  'connection_limit',
  'connect_timeout',
  'pool_timeout',
  'statement_cache_size',
  'pgbouncer',
]);

/** Deployment-only verification against the AI runtime connection. */
export async function verifyDevSharedDatabase(
  databaseUrl: string,
  expectedTarget: string,
  tenantBeta?: boolean,
) {
  const url = new URL(databaseUrl);
  const port = url.port || '5432';
  const username = decodeURIComponent(url.username);
  const pooled = url.hostname.endsWith('.pooler.supabase.com');
  const project = pooled && port === '5432' && /^pilot_app\.([a-z0-9]{20})$/.exec(username)?.[1];
  const target = (database: string) =>
    JSON.stringify(
      project ? [url.hostname, port, database, project] : [url.hostname, port, database],
    );
  const database = decodeURIComponent(url.pathname.slice(1));
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    (pooled ? !project : username !== 'pilot_app') ||
    url.searchParams.getAll('schema').length !== 1 ||
    url.searchParams.get('schema') !== 'ai' ||
    [...url.searchParams.keys()].some((key) => !options.has(key)) ||
    !database ||
    database.includes('/') ||
    digest(target(database)) !== expectedTarget
  )
    throw new Error('Invalid shared AI database target');

  const db = createAiClient(databaseUrl);
  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [identity] = await tx.$queryRaw<Array<{ db: string; role: string }>>`
        SELECT current_database() AS db, current_user AS role
      `;
      if (identity.role !== 'pilot_app' || digest(target(identity.db)) !== expectedTarget)
        throw new Error('Unexpected database identity');

      const [isolation] = await tx.$queryRaw<Array<{ safe: boolean }>>`
        SELECT NOT (
          (SELECT rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
            FROM pg_roles WHERE rolname = current_user)
          OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
                     WHERE r.rolname = current_user)
          OR has_database_privilege(current_database(), 'CREATE')
          OR EXISTS (
            SELECT FROM pg_namespace n
            WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
              AND has_schema_privilege(n.oid, 'CREATE')
          )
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
          OR has_table_privilege('ai."_prisma_migrations"', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
          OR has_any_column_privilege('ai."_prisma_migrations"', 'SELECT,INSERT,UPDATE')
          OR has_table_privilege('ai."AiDevPilotAttempt"', 'DELETE,TRUNCATE,TRIGGER')
          OR EXISTS (
            SELECT FROM pg_attribute a
            WHERE a.attrelid = 'ai."AiDevPilotAttempt"'::regclass AND a.attnum > 0
              AND NOT a.attisdropped
              AND a.attname NOT IN ('completedAt','inputTokens','outputTokens','providerRequestId','providerResponseId')
              AND has_column_privilege(a.attrelid, a.attname, 'UPDATE')
          )
        ) AS safe
      `;
      if (isolation.safe !== true) throw new Error('Unsafe shared AI runtime permissions');

      await tx.$queryRaw`SELECT CAST(${'ASSISTANT'} AS ai."AiMessageRole")::text`;
      await tx.aiDevPilotAttempt.findFirst({ select: { operationId: true } });
      const [required] = await tx.$queryRaw<Array<{ ready: boolean }>>`
        SELECT has_table_privilege('ai."AiDevPilotAttempt"', 'INSERT') AND
          has_column_privilege('ai."AiDevPilotAttempt"', 'completedAt', 'UPDATE') AND
          has_column_privilege('ai."AiDevPilotAttempt"', 'inputTokens', 'UPDATE') AND
          has_column_privilege('ai."AiDevPilotAttempt"', 'outputTokens', 'UPDATE') AND
          has_column_privilege('ai."AiDevPilotAttempt"', 'providerRequestId', 'UPDATE') AND
          has_column_privilege('ai."AiDevPilotAttempt"', 'providerResponseId', 'UPDATE') AS ready
      `;
      if (required.ready !== true) throw new Error('Missing AI ledger runtime grants');
      if (tenantBeta === false) await requireLegacyDevState(tx);
      if (tenantBeta) {
        const [beta] = await tx.$queryRaw<{ safe: boolean }[]>`
          SELECT has_table_privilege('ai."AiDevTenantEnrollment"', 'SELECT')
             AND NOT has_table_privilege('ai."AiDevTenantEnrollment"', 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
             AND NOT has_any_column_privilege('ai."AiDevTenantEnrollment"', 'INSERT,UPDATE')
             AND has_table_privilege('ai."AiDevTenantReservation"', 'SELECT')
             AND has_table_privilege('ai."AiDevTenantReservation"', 'INSERT')
             AND NOT has_table_privilege('ai."AiDevTenantReservation"', 'UPDATE,DELETE,TRUNCATE,TRIGGER')
             AND NOT has_any_column_privilege('ai."AiDevTenantReservation"', 'UPDATE')
             AS safe
        `;
        if (!beta.safe) throw new Error('Unsafe tenant beta runtime permissions');
      }
    });
  } finally {
    await db.$disconnect();
  }
}
