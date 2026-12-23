import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../../..');
const deploy = readFileSync(join(root, '.github/scripts/deploy-dev.sh'), 'utf8');
const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
const runner = join(root, '.github/scripts/dev-erp-migrations.cjs');
const section = (start: string, end: string) =>
  deploy.split(`section "${start}"`)[1].split(`section "${end}"`)[0];
const migrate = section('Database Migrations', 'Deploy');
const seed = section('Database Seed', 'Reachability');
const policy = deploy.split('erp_migration_mode=')[1].split('[[ "$requested_ai_live"')[0];
const services = 'auth hr notification subscription marketing reinsurance accounting inventory'
  .split(' ')
  .map((name) => name + '-service');

it('blocks risky SQL before routine DEV auto migration deployment', () => {
  const result = spawnSync(process.execPath, ['scripts/test-dev-erp-auto-sql-policy.cjs'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
  });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('17 checks passed');
});

describe('ordinary DEV migration and seed controls', () => {
  function mockDeploy({
    auto = true,
    first = false,
    coordinated = false,
    live = false,
    maintenance = false,
    fail = '',
    authSeed = '',
    hrSeed = '',
  } = {}) {
    return spawnSync(
      'bash',
      [
        '-c',
        `
        set -euo pipefail
        die() { echo "$*" >&2; exit 1; }
        log() { :; }
        report_migration_status() { shift; "$@"; }
        docker_compose() {
          if [[ "$*" == *"--subscription-scaffold"* ]]; then
            local phase="\${@: -1}"
            if [[ "$DEV_ERP_MIGRATION_MODE" == verify || "$TEST_LIVE" == true || "$TEST_MAINTENANCE" == true ]]; then echo status;
            else printf '%s/subscription-service\n' "$phase"; fi
            [[ "$phase/subscription-service" != "$FAIL_AT" ]]
            return
          fi
          if [[ "$*" == *"migrate status"* ]]; then
            echo status
            return
          fi
          local service="${'${@: -2:1}'}" phase="${'${@: -1}'}"
          printf '%s/%s\\n' "$phase" "$service"
          [[ "$phase/$service" != "$FAIL_AT" ]]
        }
        docker_compose_exec() {
          for argument in "$@"; do
            case "$argument" in auth-service|hr-service) echo "seed/$argument"; return 0;; esac
          done
          return 1
        }
        ai_live=$TEST_LIVE maintenance_off=$TEST_MAINTENANCE DEPLOY_PATH=/fixture
        erp_migration_mode=${policy}
        ${migrate}
        echo deployment
        ${seed}
      `,
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          DEV_ERP_MIGRATION_MODE: coordinated
            ? 'auto-coordinated'
            : first
              ? 'auto-first'
              : auto
                ? 'auto'
                : 'verify',
          DEV_ERP_DB_TARGET_SHA256: 'a'.repeat(64),
          TEST_LIVE: String(live),
          TEST_MAINTENANCE: String(maintenance),
          FAIL_AT: fail,
          SUPER_ADMIN_EMAIL: 'fixture@example.invalid',
          SUPER_ADMIN_PASSWORD: 'fixture-only',
          DEV_AUTH_SEED_ENABLED: authSeed,
          DEV_HR_SEED_ENABLED: hrSeed,
        },
      },
    );
  }

  it('limits the coordinated DEV release to Auth and Marketing and blocks before writes', () => {
    const run = (options = {}) => {
      // Uses the same deployment harness as the existing migration policy tests.
      return mockDeploy({ coordinated: true, ...options });
    };
    const ok = run();
    expect(ok.status).toBe(0);
    expect(ok.stdout.trim().split('\n')).toEqual([
      ...services.map((service) => `preflight/${service}`),
      'apply/auth-service',
      'apply/marketing-service',
      ...services.map((service) => `verify/${service}`),
      'deployment',
    ]);
    for (const options of [
      { fail: 'preflight/marketing-service' },
      { fail: 'preflight/inventory-service' },
      { authSeed: 'true' },
      { hrSeed: 'true' },
    ]) {
      const stopped = run(options);
      expect(stopped.status).toBe(1);
      expect(stopped.stdout).not.toMatch(/apply\/|deployment|seed\//);
    }
    expect(deploy).toContain('"$service" != marketing-service');
    expect(workflow).toContain("vars.DEV_ERP_MIGRATION_MODE == 'auto-coordinated'");
  });

  it('preflights all services, applies in service order, and verifies before the rollout', () => {
    const result = mockDeploy();
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual([
      ...['preflight', 'apply', 'verify'].flatMap((phase) =>
        services.map((service) => `${phase}/${service}`),
      ),
      'deployment',
    ]);
  });

  it('limits the first rollout to Auth after all preflights and refuses enabled seeds', () => {
    const result = mockDeploy({ first: true });
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual([
      ...services.map((service) => `preflight/${service}`),
      'apply/auth-service',
      ...services.map((service) => `verify/${service}`),
      'deployment',
    ]);
    for (const options of [
      { fail: 'preflight/hr-service' },
      { authSeed: 'true' },
      { hrSeed: 'true' },
    ]) {
      const blocked = mockDeploy({ first: true, ...options });
      expect(blocked.status).toBe(1);
      expect(blocked.stdout).not.toMatch(/apply\/|deployment|seed\//);
    }
  });

  it.each(['preflight/inventory-service', 'apply/subscription-service', 'verify/auth-service'])(
    'aborts the rollout on %s',
    (fail) => {
      const result = mockDeploy({ fail });
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain('deployment');
      if (fail.startsWith('preflight')) expect(result.stdout).not.toContain('apply/');
      if (fail.startsWith('apply')) expect(result.stdout).not.toContain('apply/marketing-service');
    },
  );

  it.each([{ live: true }, { maintenance: true }, { auto: false }])(
    'keeps verification mode read-only for %j',
    (options) => {
      const result = mockDeploy({
        ...options,
        authSeed: options.auto === false ? '' : 'true',
        hrSeed: options.auto === false ? '' : 'true',
      });
      expect(result.status).toBe(0);
      expect(result.stdout.trim().split('\n')).toEqual([
        ...Array<string>(8).fill('status'),
        'deployment',
      ]);
    },
  );

  it.each([
    { authSeed: 'true', expected: 'seed/auth-service', absent: 'seed/hr-service' },
    { hrSeed: 'true', expected: 'seed/hr-service', absent: 'seed/auth-service' },
  ])('honors only the explicitly enabled seed', ({ expected, absent, ...options }) => {
    const result = mockDeploy(options);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(expected);
    expect(result.stdout).not.toContain(absent);
  });
});

it('derives the private workflow output only from matching independently provisioned DEV URLs', () => {
  const binding = workflow
    .split('name: Verify the shared DEV target for ERP migrations')[1]
    .split('name: Deploy via SSH')[0];
  expect(binding).toContain('secrets.DEV_AI_DATABASE_URL');
  expect(binding).toContain('--verify-shared-target');
  expect(workflow).toContain('secrets.DEV_DATABASE_URL');
  expect(workflow).toContain('steps.erp_database.outputs.target_sha256');
  expect(workflow).not.toContain('vars.DEV_ERP_DB_TARGET_SHA256');
  const directory = mkdtempSync(join(tmpdir(), 'wp-target-output-'));
  try {
    const output = join(directory, 'digest');
    const primary = 'postgresql://fixture:fixture-secret@127.0.0.1/dev?sslmode=require';
    const restricted =
      'postgresql://pilot_app:pilot-secret@127.0.0.1/dev?schema=ai&sslmode=require';
    const run = (url: string) =>
      spawnSync(process.execPath, [runner, '--verify-shared-target'], {
        encoding: 'utf8',
        env: { GITHUB_OUTPUT: output, DATABASE_URL: primary, DEV_AI_DATABASE_URL: url },
      });
    for (const input of [
      '',
      restricted.replace('/dev?', '/other?'),
      restricted.replace('pilot_app:', 'fixture:'),
      restricted.replace('pilot-secret', 'fixture-secret'),
    ]) {
      const invalid = run(input);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toBe('DEV ERP shared database target verification failed\n');
      expect(() => readFileSync(output)).toThrow();
    }
    const valid = run(restricted);
    expect(valid.status).toBe(0);
    expect(valid.stdout).toBe('DEV ERP shared database target verified\n');
    expect(readFileSync(output, 'utf8')).toMatch(/^target_sha256=[a-f0-9]{64}\n$/);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

it('rechecks the exact first Auth migration and catalog and rejects pending migrations elsewhere', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const { inspectDatabase, readPackage } = require(${JSON.stringify(runner)});
    const currentAuth = readPackage('apps/auth-service');
    assert.equal(currentAuth.length, 38);
    assert.equal(currentAuth[36].name, '20261218100000_add_login_challenge');
    assert.equal(currentAuth[37].name, '20261222100000_add_action_challenge');
    // Exercise the historical 36-migration first-rollout contract.
    const packaged = currentAuth.slice(0, 36);
    assert.equal(packaged.length, 36);
    const ledger = packaged.map(({ name, checksum }) => ({
      migration_name: name, checksum, finished: true, rolled_back: false,
    }));
    const target = { database: 'dev', schema: 'w_auth', ledgerSchema: 'w_auth' };
    const check = (action, { entries = ledger.slice(0, 35), objects = { absent: true },
      migrations = packaged, service = 'auth-service' } = {}) => {
      const client = { $transaction: (read) => read({
        $executeRaw: async ([sql]) => assert.equal(sql, 'SET TRANSACTION READ ONLY'),
        $queryRaw: async ([sql]) => sql.includes('pg_index') ? [objects] :
          [{ database: 'dev', schema: 'w_auth', read_only: true, owned_schema_exists: true }],
        $queryRawUnsafe: async () => entries,
      }) };
      return inspectDatabase(client, target, migrations, { service, action });
    };
    (async () => {
      assert.equal(await check('preflight'), 1);
      assert.equal(await check('apply'), 1);
      await assert.rejects(check('apply', { objects: { absent: false } }), /analytics-objects/);
      await assert.rejects(check('apply', { entries: ledger }), /unexpected-first-rollout-auth-history/);
      await assert.rejects(check('preflight', { entries: ledger.slice(0, 34) }), /unexpected-first-rollout-auth-history/);
      await assert.rejects(check('preflight', { migrations: [...packaged, packaged[35]] }), /unexpected-first-rollout-auth-history/);
       await assert.rejects(check('preflight', { migrations: currentAuth }), /unexpected-first-rollout-auth-history/);
      await assert.rejects(check('apply', { migrations: [...packaged.slice(0, 35), { ...packaged[35], checksum: 'wrong' }] }), /first-rollout-auth-checksum-mismatch/);
      await assert.rejects(check('preflight', { service: 'hr-service' }), /unexpected-first-rollout-pending-migrations/);
      await assert.rejects(check('verify', { entries: ledger }), /analytics-objects/);
      assert.equal(await check('verify', { entries: ledger, objects: { installed: true } }), 0);
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

it('rejects wrong target pins, divergent and failed histories, and modified migration SQL', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const os = require('node:os');
      const path = require('node:path');
      const script = './.github/scripts/dev-erp-migrations.cjs';
      const { validateTarget, readPackage, pendingCount } = require(script);
      const { databaseTarget } = require('./.github/scripts/dev-ai-shared-database-target.cjs');
      const url = 'postgresql://fixture@127.0.0.1:54429/disposable?schema=w_auth';
      const env = { DEPLOY_ENV: 'dev', DATABASE_URL: url, DEV_ERP_DB_TARGET_SHA256: databaseTarget(url) };
      assert.equal(validateTarget('auth-service', env).schema, 'w_auth');
      assert.throws(() => validateTarget('auth-service', {...env, DATABASE_URL: url.replace('disposable','other')}), /database-target-mismatch/);
      assert.throws(() => validateTarget('auth-service', {...env, DATABASE_URL: url + '&schema=hr'}), /schema-target-mismatch/);
      assert.throws(() => validateTarget('ai-service', env), /invalid-service-or-environment/);

      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-erp-migration-files-'));
      try {
        const migrations = path.join(tmp, 'prisma/migrations');
        const known = '20260101000000_known';
        const next = '20260101000001_next';
        for (const name of [known, next]) {
          fs.mkdirSync(path.join(migrations, name), { recursive: true });
          fs.writeFileSync(path.join(migrations, name, 'migration.sql'), 'SELECT 1;');
        }
        const initial = readPackage(tmp);
        const valid = {migration_name: known, checksum: [...initial[0].checksums][0], finished: true, rolled_back: false};
        assert.equal(pendingCount(initial, [valid]), 1);
        assert.throws(() => pendingCount(initial, [{...valid, migration_name: next}]), /divergent-migration-history/);
        assert.throws(() => pendingCount(initial, [{...valid, finished: false}]), /incomplete-migration-history/);
        assert.throws(() => pendingCount(initial, [valid, valid]), /duplicate-migration-history/);
        fs.appendFileSync(path.join(migrations, known, 'migration.sql'), '\\nSELECT 2;');
        assert.throws(() => pendingCount(readPackage(tmp), [valid]), /migration-checksum-mismatch/);
      } finally {
        fs.rmSync(tmp, { recursive: true });
      }
    `,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

it('keeps the model-free Subscription exception fail-closed', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const { inspectSubscriptionDatabase } = require('./.github/scripts/dev-erp-migrations.cjs');
    const target = { database: 'postgres', ledgerSchema: 'w_auth' };
    const facts = { database: 'postgres', schema: 'w_auth', read_only: true,
      billing_exists: true, public_ledger_exists: true, relations: 0, types: 0, functions: 0 };
    const ledger = [{ migration_name: '20260924160000_add_marketing_crm_settings_foundation',
      finished: true, rolled_back: false }];
    const check = (f = facts, rows = ledger) => inspectSubscriptionDatabase({
      $transaction: (fn) => fn({
        $executeRaw: async ([sql]) => assert.equal(sql, 'SET TRANSACTION READ ONLY'),
        $queryRaw: async () => [f],
        $queryRawUnsafe: async () => rows,
      }),
    }, target);
    (async () => {
      await check();
      for (const altered of [
        { read_only: false }, { schema: 'public' }, { billing_exists: false },
        { public_ledger_exists: false }, { relations: 1 }, { types: 1 }, { functions: 1 },
      ]) await assert.rejects(check({ ...facts, ...altered }), /unexpected-subscription-database-state/);
      for (const bad of [[], [{ ...ledger[0], finished: false }],
        [{ ...ledger[0], migration_name: 'unexpected' }], [ledger[0], ledger[0]]])
        await assert.rejects(check(facts, bad), /unexpected-subscription-public-ledger/);
    })().catch((e) => { console.error(e); process.exitCode = 1; });
  `,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(deploy).toContain('verify_subscription_scaffold verify');
  expect(deploy).toContain('verify_subscription_scaffold "$phase"');
  expect(workflow).toContain('apps/subscription-service/prisma/schema.prisma');
});

it('pins the coordinated release to exact migrations and validates safe resume stages', () => {
  const run = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const { readPackage, assertCoordinatedHistory, inspectDatabase } =
      require('./.github/scripts/dev-erp-migrations.cjs');
    const currentAuth = readPackage('apps/auth-service');
    assert.equal(currentAuth.length, 38);
    assert.equal(currentAuth[36].name, '20261218100000_add_login_challenge');
    assert.equal(currentAuth[37].name, '20261222100000_add_action_challenge');
    // Historical coordinated mode must not admit new Auth migrations.
    const auth = currentAuth.slice(0, 36);
    const marketing = readPackage('apps/marketing-service');
    const ledger = (pkg, n) => pkg.slice(0,n).map(({name,checksum}) => ({
      migration_name:name, checksum, finished:true, rolled_back:false,
    }));
    const check = (service, action, packaged, applied, catalog) => {
      const target = { database:'postgres', schema: service === 'auth-service' ? 'w_auth' : 'marketing',
        ledgerSchema: service === 'auth-service' ? 'w_auth' : 'marketing' };
      return inspectDatabase({ $transaction: (cb) => cb({
        $executeRaw: async ([sql]) => assert.equal(sql, 'SET TRANSACTION READ ONLY'),
        $queryRaw: async ([sql]) => sql.includes('pg_index') ? [catalog] :
          [{ database:'postgres', schema:target.schema, read_only:true, owned_schema_exists:true }],
        $queryRawUnsafe: async () => applied,
      }) }, target, packaged, {service, action, mode:'auto-coordinated'});
    };
    const absent = { enum_absent:true, connection_absent:true, event_absent:true };
    const first = { enum_values:['GOOGLE','MICROSOFT'],
      connection_installed:true, event_absent:true };
    const final = { ...first, event_installed:true };
    (async () => {
      assert.equal(auth.length,36); assert.equal(marketing.length,45);
       await assert.rejects(check('auth-service','preflight',currentAuth,ledger(auth,36),{installed:true}), /unexpected-coordinated-auth-history/);
      assert.equal(await check('auth-service','preflight',auth,ledger(auth,35),{absent:true}),1);
      assert.equal(await check('auth-service','preflight',auth,ledger(auth,36),{installed:true}),0);
      assert.equal(await check('marketing-service','preflight',marketing,ledger(marketing,43),absent),2);
      assert.equal(await check('marketing-service','preflight',marketing,ledger(marketing,44),first),1);
      assert.equal(await check('marketing-service','verify',marketing,ledger(marketing,45),final),0);
      await assert.rejects(check('marketing-service','preflight',marketing,ledger(marketing,44),absent), /marketing-objects/);
      await assert.rejects(check('marketing-service','verify',marketing,ledger(marketing,44),first), /verification-state/);
      await assert.rejects(check('marketing-service','preflight',marketing,
        ledger(marketing,43).map((r,i) => i===0 ? {...r,checksum:'wrong'} : r),absent), /checksum-mismatch/);
      await assert.rejects(check('marketing-service','preflight',
        [...marketing,{name:'20261217000000_unreviewed',checksum:'wrong'}],ledger(marketing,43),absent), /marketing-history/);
      await assert.rejects(check('auth-service','preflight',auth,ledger(auth,35),{installed:true}), /analytics-objects/);
      await assert.rejects(check('auth-service','verify',auth,ledger(auth,35),{absent:true}), /verification-state/);
      const bad = {...marketing[44],checksum:'changed'};
      await assert.rejects(check('marketing-service','preflight',
        [...marketing.slice(0,44),bad],ledger(marketing,43),absent), /marketing-history/);
    })().catch(e => {console.error(e);process.exitCode=1});
  `,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
});
