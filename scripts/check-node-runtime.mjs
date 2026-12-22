#!/usr/bin/env node
/** Dependency-free check for the repository's pinned Node.js runtime. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const version = read('.nvmrc').trim();
assert.match(version, /^24\.\d+\.\d+$/, 'Use a patched Node.js 24 LTS release');
assert.equal(process.versions.node, version, 'Use the exact Node version in .nvmrc');
const probe = read('.github/scripts/dev-auth-candidate-status.sh');
assert.ok(probe.includes(`process.versions.node.split(".")[0] !== "${version.split('.')[0]}"`),
  'Auth candidate runtime probe must match .nvmrc');
const engine = `>=${version} <25`;
const frontend = 'apps/web/work-phelo-web';
for (const [manifest, lock] of [
  ['package.json', 'package-lock.json'],
  [`${frontend}/package.json`, `${frontend}/package-lock.json`],
]) {
  assert.equal(json(manifest).engines.node, engine, `${manifest}: Node engine drift`);
  assert.equal(json(lock).packages[''].engines.node, engine, `${lock}: Node engine drift`);
  assert.match(json(lock).packages['node_modules/@types/node'].version, /^24\./, `${lock}: Node typings drift`);
}

const dockerfiles = readdirSync(join(root, 'apps'), { withFileTypes: true })
  .filter((dir) => dir.isDirectory() && existsSync(join(root, 'apps', dir.name, 'Dockerfile')))
  .map((dir) => `apps/${dir.name}/Dockerfile`)
  .concat(`${frontend}/Dockerfile`);
assert.ok(dockerfiles.includes('apps/ai-service/Dockerfile'), 'AI image is missing');
let sharedDigest;
for (const path of dockerfiles) {
  const bases = read(path).split('\n').filter((line) => /^FROM\s+node:/i.test(line));
  assert.ok(bases.length, `${path}: no Node image base`);
  for (const line of bases) {
    const match = line.match(/^FROM node:([^\s@]+)-alpine@(sha256:[a-f0-9]{64}) AS \S+$/);
    assert.ok(match, `${path}: expected an immutable Node Alpine base: ${line}`);
    assert.equal(match[1], version, `${path}: Node version drift`);
    sharedDigest ??= match[2];
    assert.equal(match[2], sharedDigest, `${path}: Node image digest drift`);
  }
}

for (const file of ['ci.yml', 'deploy-dev.yml', 'deploy-prod.yml']) {
  const workflow = read(`.github/workflows/${file}`);
  const setupCount = [...workflow.matchAll(/uses:\s*actions\/setup-node@/g)].length;
  const sourceCount = [...workflow.matchAll(/^\s*node-version-file:\s*['"]?\.nvmrc['"]?\s*$/gm)].length;
  assert.ok(setupCount, `${file}: setup-node missing`);
  assert.equal(sourceCount, setupCount, `${file}: all setup-node steps must use .nvmrc`);
  assert.doesNotMatch(workflow, /^\s*node-version:/m, `${file}: hardcoded Node version`);
}
console.log(`Node.js ${version}: engines, lockfiles, ${dockerfiles.length} Dockerfiles and three workflows aligned.`);
console.log(`Shared immutable image digest: ${sharedDigest}`);
