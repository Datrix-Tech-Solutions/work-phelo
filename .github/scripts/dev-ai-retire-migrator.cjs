const { databaseTarget } = require('./dev-ai-shared-database-target.cjs');

async function retire(db, env) {
  const url = new URL(env.DATABASE_URL);
  if (databaseTarget(url.toString()) !== env.DEV_AI_SHARED_DB_TARGET_SHA256)
    throw new Error('Wrong shared DEV target');

  await db.$transaction(
    async (tx) => {
      const [state] = await tx.$queryRaw`
      SELECT current_database() AS db,
        has_database_privilege(current_database(), 'CREATE WITH GRANT OPTION') AS can_revoke,
        EXISTS (
          SELECT FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner
          WHERE n.nspname = 'ai' AND r.rolname = 'ai_dev_migrator'
            AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
        ) AS migrator_owns_ai,
        EXISTS (
          SELECT FROM pg_namespace n JOIN pg_class c ON c.relnamespace = n.oid
          WHERE n.nspname = 'ai' AND c.relname = '_prisma_migrations' AND c.relkind = 'r'
        ) AS has_history
    `;
      if (
        decodeURIComponent(url.pathname.slice(1)) !== state.db ||
        !state.can_revoke ||
        !state.migrator_owns_ai ||
        !state.has_history
      )
        throw new Error('Wrong database, role ownership or grants');

      const quotedDatabase = '"' + state.db.replaceAll('"', '""') + '"';
      await tx.$executeRawUnsafe(
        'REVOKE CREATE ON DATABASE ' + quotedDatabase + ' FROM ai_dev_migrator',
      );
      await tx.$executeRaw`ALTER ROLE ai_dev_migrator NOLOGIN PASSWORD NULL`;
      const [after] = await tx.$queryRaw`
      SELECT NOT rolcanlogin AND
        NOT has_database_privilege(oid, current_database(), 'CREATE') AS retired
      FROM pg_roles WHERE rolname = 'ai_dev_migrator'
    `;
      if (after?.retired !== true) throw new Error('Effective migration privileges remain');
    },
    { timeout: 10000 },
  );
}

if (require.main === module) {
  const { PrismaClient } = require('/app/apps/auth-service/prisma/generated/client');
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  retire(db, process.env)
    .then(() => console.log('AI migrator login, password and database CREATE retired.'))
    .catch(() => {
      console.error('AI migrator retirement refused the target, role or effective privileges.');
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect().catch(() => {}));
}

module.exports = { retire };
