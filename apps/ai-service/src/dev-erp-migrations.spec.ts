import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../..');
const deploy = readFileSync(join(root, '.github/scripts/deploy-dev.sh'), 'utf8');
const section = (start: string, end: string) =>
  deploy.split(`section "${start}"`)[1].split(`section "${end}"`)[0];
const migrate = section('Database Migrations', 'Deploy');
const seed = section('Database Seed', 'Reachability');
const policy = deploy.split('erp_migration_mode=')[1].split('[[ "$requested_ai_live"')[0];
const services = 'auth hr notification subscription marketing reinsurance accounting inventory'
  .split(' ')
  .map((name) => name + '-service');

describe('ordinary DEV migration and seed controls', () => {
  function mockDeploy({
    auto = true,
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
          DEV_ERP_MIGRATION_MODE: auto ? 'auto' : 'verify',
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
