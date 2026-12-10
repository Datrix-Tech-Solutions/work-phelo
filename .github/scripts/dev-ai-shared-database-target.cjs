const { createHash } = require('node:crypto');
const { appendFileSync } = require('node:fs');

const port = (url) => url.port || '5432';
const database = (url) => decodeURIComponent(url.pathname.slice(1));
const username = (url) => decodeURIComponent(url.username);
const isSharedPooler = (url) => url.hostname.endsWith('.pooler.supabase.com');

function routingIdentity(url) {
  if (!isSharedPooler(url)) return { role: username(url) };
  const match = /^([a-z_][a-z0-9_]*)\.([a-z0-9]{20})$/.exec(username(url));
  if (port(url) !== '5432' || !match) throw new Error('Invalid shared pooler routing identity');
  return { role: match[1], project: match[2] };
}

function databaseTarget(raw) {
  const url = new URL(raw);
  const name = database(url);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !name ||
    name.includes('/')
  )
    throw new Error('Invalid DEV database target');
  const { project } = routingIdentity(url);
  const target = [url.hostname, port(url), name];
  if (project) target.push(project);
  return createHash('sha256').update(JSON.stringify(target), 'utf8').digest('hex');
}

function bindAiConnection(reference, raw, role) {
  const source = new URL(reference);
  const staged = new URL(raw);
  const { project } = routingIdentity(source);
  const routedUser = project ? role + '.' + project : role;
  if (
    !staged.password ||
    staged.hash ||
    ![role, routedUser].includes(username(staged)) ||
    decodeURIComponent(staged.password) === decodeURIComponent(source.password) ||
    ['sslidentity', 'sslpassword'].some((key) => source.searchParams.has(key)) ||
    staged.searchParams.getAll('schema').length !== 1 ||
    staged.searchParams.get('schema') !== 'ai'
  )
    throw new Error('Invalid restricted AI connection');
  staged.username = routedUser;
  if (databaseTarget(staged.toString()) !== databaseTarget(reference))
    throw new Error('Restricted AI database does not match shared DEV');
  for (const key of ['sslmode', 'sslcert', 'sslaccept', 'sslidentity', 'sslpassword']) {
    const original = source.searchParams.getAll(key);
    const scoped = staged.searchParams.getAll(key);
    if (original.length > 1 || JSON.stringify(original) !== JSON.stringify(scoped))
      throw new Error('Restricted AI TLS settings do not match shared DEV');
  }
  return staged.toString();
}

if (require.main === module) {
  try {
    const source = process.env.DATABASE_URL;
    const records = [['target_sha256', databaseTarget(source)]];
    for (const [envName, output, role] of [
      ['DEV_AI_DATABASE_URL', 'runtime_url', 'pilot_app'],
      ['DEV_AI_MIGRATION_DATABASE_URL', 'migration_url', 'ai_dev_migrator'],
    ]) {
      if (!(envName in process.env)) continue;
      records.push([output, bindAiConnection(source, process.env[envName], role)]);
    }
    for (const [key, value] of records) {
      if (key !== 'target_sha256') {
        console.log('::add-mask::' + value.replaceAll('%', '%25'));
      }
      appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n');
    }
  } catch {
    console.error('Cannot bind restricted AI connections to the shared DEV database');
    process.exitCode = 1;
  }
}

module.exports = { databaseTarget, bindAiConnection, routingIdentity };
