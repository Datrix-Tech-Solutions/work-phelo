const { createHash } = require('node:crypto');
const { appendFileSync } = require('node:fs');

/** Export only an opaque target digest from the existing DEV database setting. */
function databaseTarget(raw) {
  const url = new URL(raw);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !database ||
    database.includes('/')
  )
    throw new Error('Invalid DEV database target');

  return createHash('sha256')
    .update(JSON.stringify([url.hostname, url.port || '5432', database]), 'utf8')
    .digest('hex');
}

if (require.main === module) {
  try {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      'target_sha256=' + databaseTarget(process.env.DATABASE_URL) + '\n',
    );
  } catch {
    console.error('Cannot bind the shared DEV database target');
    process.exitCode = 1;
  }
}

module.exports = { databaseTarget };
