const {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = 'Datrix-Tech-Solutions/work-phelo';
const labels = ['DEV_AI_DATABASE_URL', 'DEV_AI_MIGRATION_DATABASE_URL'];

function target(url) {
  return createHash('sha256')
    .update(
      JSON.stringify([url.hostname, url.port || '5432', decodeURIComponent(url.pathname.slice(1))]),
    )
    .digest('hex');
}

function derive(reference, role, password) {
  const url = new URL(reference.toString());
  url.username = role;
  url.password = password;
  url.search = '';
  url.hash = '';
  for (const key of ['sslmode', 'sslcert', 'sslaccept']) {
    if (reference.searchParams.getAll(key).length > 1) throw new Error();
    if (reference.searchParams.has(key)) url.searchParams.set(key, reference.searchParams.get(key));
  }
  url.searchParams.set('schema', 'ai');
  return url;
}

function encode(output, env = process.env) {
  const source = new URL(env.DEV_DATABASE_URL);
  if (
    !['postgres:', 'postgresql:'].includes(source.protocol) ||
    !source.hostname ||
    !source.username ||
    !source.password ||
    !source.pathname.slice(1) ||
    source.searchParams.has('sslidentity') ||
    source.searchParams.has('sslpassword') ||
    source.searchParams.has('host') ||
    /[\r\n\0]/.test(env.DEV_DATABASE_URL) ||
    env.GITHUB_REPOSITORY !== repo ||
    !/^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID) ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA)
  )
    throw new Error();
  const publicKey = createPublicKey({
    key: Buffer.from(env.DEV_AI_ROLE_EXPORT_PUBLIC_KEY, 'base64'),
    format: 'der',
    type: 'spki',
  });
  if (publicKey.asymmetricKeyType !== 'rsa' || publicKey.asymmetricKeyDetails.modulusLength < 3072)
    throw new Error();

  const runtimePassword = randomBytes(32).toString('hex');
  const migratorPassword = randomBytes(32).toString('hex');
  const expected = target(source);
  const details = {
    repository: repo,
    run: env.GITHUB_RUN_ID,
    sha: env.GITHUB_SHA,
    target: expected,
  };
  const secrets = labels.map((name, index) => ({
    name,
    value: derive(
      source,
      ['pilot_app', 'ai_dev_migrator'][index],
      [runtimePassword, migratorPassword][index],
    ).toString(),
  }));
  const key = randomBytes(32);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(JSON.stringify(details)));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(secrets)), cipher.final()]);
    const wrapped = publicEncrypt(
      { key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      key,
    );
    writeFileSync(
      join(output, 'export.json'),
      JSON.stringify({
        details,
        encrypted: encrypted.toString('base64'),
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        wrapped: wrapped.toString('base64'),
      }),
      { mode: 0o600, flag: 'wx' },
    );
  } finally {
    key.fill(0);
  }
  writeFileSync(
    join(output, 'initializer.env'),
    [
      'DATABASE_URL=' + env.DEV_DATABASE_URL,
      'SHARED_TARGET=' + expected,
      'AI_RUNTIME_PASSWORD=' + runtimePassword,
      'AI_MIGRATOR_PASSWORD=' + migratorPassword,
      '',
    ].join('\n'),
    { mode: 0o600, flag: 'wx' },
  );
}

function decode(file, keyFile, run, sha) {
  const { details, encrypted, iv, tag, wrapped } = JSON.parse(readFileSync(file, 'utf8'));
  if (details.repository !== repo || details.run !== run || details.sha !== sha) throw new Error();
  const key = privateDecrypt(
    {
      key: readFileSync(keyFile),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(wrapped, 'base64'),
  );
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    cipher.setAAD(Buffer.from(JSON.stringify(details)));
    cipher.setAuthTag(Buffer.from(tag, 'base64'));
    const values = JSON.parse(
      Buffer.concat([cipher.update(Buffer.from(encrypted, 'base64')), cipher.final()]).toString(
        'utf8',
      ),
    );
    if (
      values.length !== labels.length ||
      !values.every((record, index) => {
        const url = new URL(record.value);
        return (
          record.name === labels[index] &&
          url.username === ['pilot_app', 'ai_dev_migrator'][index] &&
          /^[a-f0-9]{64}$/.test(url.password) &&
          url.searchParams.get('schema') === 'ai' &&
          target(url) === details.target
        );
      })
    )
      throw new Error();
    return values;
  } finally {
    key.fill(0);
  }
}

function stage(file, keyFile, run, sha) {
  const values = decode(file, keyFile, run, sha);
  const gh = (args, input) =>
    spawnSync('gh', [...args, '--repo', repo], {
      input,
      encoding: 'utf8',
    });
  const result = gh(['secret', 'list', '--env', 'dev', '--json', 'name']);
  if (result.status !== 0 || JSON.parse(result.stdout).some(({ name }) => labels.includes(name)))
    throw new Error();
  for (const { name, value } of values) {
    if (gh(['secret', 'set', name, '--env', 'dev'], value).status !== 0) throw new Error();
    console.log(name + ': staged');
  }
}

if (require.main === module) {
  try {
    const [command, ...args] = process.argv.slice(2);
    if (command === 'prepare' && args.length === 1) encode(...args);
    else if (command === 'stage' && args.length === 4) stage(...args);
    else throw new Error();
  } catch {
    console.error(
      'DEV AI credential handling stopped. Check the trusted export and existing secret names.',
    );
    process.exitCode = 1;
  }
}

module.exports = { encode, decode };
