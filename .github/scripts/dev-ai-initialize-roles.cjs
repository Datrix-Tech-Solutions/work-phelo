const { createHmac, createHash, randomBytes, pbkdf2Sync } = require('node:crypto');

function scram(password) {
  if (!/^[a-f0-9]{64}$/.test(password)) throw new Error();
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
  try {
    const hmac = (purpose) => createHmac('sha256', salted).update(purpose).digest();
    const stored = createHash('sha256').update(hmac('Client Key')).digest('base64');
    return (
      'SCRAM-SHA-256$4096:' +
      salt.toString('base64') +
      '$' +
      stored +
      ':' +
      hmac('Server Key').toString('base64')
    );
  } finally {
    salted.fill(0);
    salt.fill(0);
  }
}

const bindDatabase = (url) =>
  createHash('sha256')
    .update(
      JSON.stringify([url.hostname, url.port || '5432', decodeURIComponent(url.pathname.slice(1))]),
    )
    .digest('hex');

async function provision(db, env) {
  const url = new URL(env.DATABASE_URL);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    bindDatabase(url) !== env.SHARED_TARGET ||
    env.AI_RUNTIME_PASSWORD === env.AI_MIGRATOR_PASSWORD
  )
    throw new Error();
  const runtimeVerifier = scram(env.AI_RUNTIME_PASSWORD);
  const migratorVerifier = scram(env.AI_MIGRATOR_PASSWORD);
  await db.$transaction(
    async (tx) => {
      const [state] = await tx.$queryRaw`
      SELECT current_database() AS db,
        (SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user) AS can_create,
        has_database_privilege(current_database(), 'CREATE WITH GRANT OPTION') AS can_grant_create,
        has_database_privilege(current_database(), 'CONNECT WITH GRANT OPTION') AS can_grant_connect,
        EXISTS (SELECT FROM pg_roles WHERE rolname IN ('pilot_app', 'ai_dev_migrator')) AS roles_exist,
        EXISTS (SELECT FROM pg_namespace WHERE nspname = 'ai') AS schema_exists
    `;
      if (
        decodeURIComponent(url.pathname.slice(1)) !== state.db ||
        state.can_create !== true ||
        state.can_grant_create !== true ||
        state.can_grant_connect !== true ||
        state.roles_exist ||
        state.schema_exists
      )
        throw new Error();

      const database = '"' + state.db.replaceAll('"', '""') + '"';
      const attributes =
        'LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
      // Role names are fixed; SCRAM verifiers are constructed from base64-only strings.
      await tx.$executeRawUnsafe(
        'CREATE ROLE pilot_app ' + attributes + " PASSWORD '" + runtimeVerifier + "'",
      );
      await tx.$executeRawUnsafe(
        'CREATE ROLE ai_dev_migrator ' + attributes + " PASSWORD '" + migratorVerifier + "'",
      );
      await tx.$executeRawUnsafe(
        'GRANT CONNECT ON DATABASE ' + database + ' TO pilot_app, ai_dev_migrator',
      );
      await tx.$executeRawUnsafe('GRANT CREATE ON DATABASE ' + database + ' TO ai_dev_migrator');
    },
    { timeout: 10000 },
  );
}

module.exports = { provision, bindDatabase };

if (require.main === module) {
  const { PrismaClient } = require('/app/apps/auth-service/prisma/generated/client');
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  provision(db, process.env)
    .then(() => console.log('Created both restricted DEV AI roles and scoped database grants.'))
    .catch(() => {
      console.error(
        'DEV AI role initialization refused the target, permissions or preexisting state.',
      );
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect().catch(() => {}));
}
