import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../../..');
const scripts = join(root, '.github/scripts');
const read = (file: string) => readFileSync(join(scripts, file), 'utf8');
const inventory = read('dev-own-leave-inventory.sh');

describe('DEV read-only diagnostics', () => {
  it.each([
    ['Error: P1000: authentication failed', 'database-authentication'],
    ['Error: P1001: unreachable', 'database-connectivity-or-tls'],
    ['Error: P1012: schema validation', 'database-url-schema-or-access'],
    ['Following migration(s) have failed:', 'migration-history'],
    ['Following migration(s) have not yet been applied:', 'pending-migrations'],
    ['Following migration have not yet been applied:', 'pending-migrations'],
    ['Following migrations have not yet been applied:', 'pending-migrations'],
    ['Following migration have failed:', 'migration-history'],
    ['Following migrations have failed:', 'migration-history'],
    ['The current database is not managed by Prisma Migrate.', 'migration-history-not-initialized'],
    ['Error: Schema engine error:', 'schema-engine-error'],
    ['unrecognized host error', 'unclassified'],
  ])('classifies %s and discards both command streams', (message, category) => {
    const result = spawnSync(
      'bash',
      [
        '-c',
        'source "$1"; shift; report_migration_status auth-service bash -c \'printf "%s\\n" "$1" "$2"; printf "%s\\n" "$2" >&2; exit 7\' _ "$@"',
        '_',
        join(scripts, 'deploy-common.sh'),
        message,
        'postgresql://private-user:private-password@private-host/example',
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(7);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe(
      `migration_status service=auth-service result=fail exit=7 category=${category}`,
    );
  });

  it('keeps zero as the only passing command exit', () => {
    const result = spawnSync(
      'bash',
      [
        '-c',
        'source "$1"; report_migration_status auth-service bash -c \'echo private-url; exit 0\'',
        '_',
        join(scripts, 'deploy-common.sh'),
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
  });

  it('runs the guarded inspection for every replica and drops raw output', () => {
    const id = 'a'.repeat(64);
    const second = 'b'.repeat(64);
    const third = 'c'.repeat(64);
    const token = 'f'.repeat(64);
    const mock = `
      timeout() { shift; "$@"; }
      docker() {
        case "$1 $2" in
          'ps --no-trunc')
            case "${'${!#}'}" in
              *=api-gateway) echo '${id}';;
              *=hr-service) printf '%s\\n' '${second}' '${third}';;
              *=redis) echo '${id}';;
              *=auth-service) echo '${id}';;
            esac;;
          'inspect --format')
            case "$3" in
              *Mounts*) echo '[]';;
              *Health*) echo healthy;;
              *) echo 'sha256:${id}';;
            esac;;
          'image inspect') echo 'ghcr.io/example/service@sha256:${id}';;
          'exec -i')
            cat >/dev/null
            echo 'prototype_effective=OFF'
            echo 'clock_sample=1700000000000'
            echo 'connection_string=redis://secret@host'
            if [[ "$3" == '${second}' ]]; then
              echo 'authority_token=${token}'
              echo 'replay_epoch=PASS'
            fi;;
          'exec ${id}')
            if [[ "$3" == redis-cli && "$5" == INFO ]]; then
              printf 'maxmemory_policy:noeviction\\nmaxmemory:33554432\\n'
            elif [[ "$3" == redis-cli && "$5" == ACL ]]; then
              echo OK
            elif [[ "$3" == sh && "$5" == *'migrate status'* ]]; then
              echo 'Error: P1000: private connection string' >&2
              return 1
            else
              return 70
            fi;;
          *) return 70;;
        esac
      }
    `;
    const result = spawnSync(
      'bash',
      [
        '-c',
        `source "$1"\n${mock}\nsource "$2"`,
        '_',
        join(scripts, 'deploy-common.sh'),
        join(scripts, 'dev-own-leave-inventory.sh'),
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('api-gateway_replicas=1');
    expect(result.stdout).toContain('hr-service_replicas=2');
    expect(result.stdout).toContain('prototype_effective=OFF');
    expect(result.stdout).toContain('shared_replay_authority=NOT_VERIFIED');
    expect(result.stdout).toContain('erp_redis_default_cannot_replace_marker=FAIL');
    expect(result.stdout).toContain('auth_running_migration_status=FAIL');
    expect(result.stderr).toContain('category=database-authentication');
    expect(result.stdout + result.stderr).not.toMatch(
      /redis:\/\/|private connection|string=|authority_token|f{64}/,
    );
  });

  it('checks synthetic audit metadata without returning file content or paths', () => {
    const directory = mkdtempSync(join(tmpdir(), 'own-leave-inventory-'));
    try {
      writeFileSync(join(directory, 'audit.jsonl'), 'private audit canary', {
        mode: 0o600,
      });
      const probe = inventory.split("<<'NODE'\n")[1].split('\nNODE\n')[0];
      const result = spawnSync(
        process.execPath,
        [
          '-',
          'hr-service',
          JSON.stringify([{ Destination: realpathSync(directory), RW: true, Type: 'volume' }]),
        ],
        {
          input: probe,
          encoding: 'utf8',
          env: {
            DEPLOY_ENV: 'dev',
            NODE_ENV: 'production',
            OWN_LEAVE_PROTOTYPE_ENABLED: 'true',
            OWN_LEAVE_PROTOTYPE_STATE_DIR: directory,
            OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL: 'redis://wrong-user:private-password@127.0.0.1:1',
          },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('prototype_flag=ON');
      expect(result.stdout).toContain('audit_directory=PASS');
      expect(result.stdout).toContain('audit_file=PASS');
      expect(result.stdout).toContain('audit_persistent_mount=PASS');
      expect(result.stdout).toContain('replay_configuration=FAIL');
      expect(result.stdout + result.stderr).not.toMatch(
        /private audit canary|private-password|own-leave-inventory-/,
      );
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  const candidateScript = 'dev-auth-candidate-status.sh';

  it.each([
    ['matching-candidate', 8, 'exit=8 category=database-connectivity-or-tls'],
    ['detailed-ledger', 8, 'auth_inventory_detail=COMPLETE'],
    ['staged-mismatch', 0, 'reason=staged-image-mismatch'],
    ['digest-mismatch', 0, 'reason=local-digest-mismatch'],
    ['network-mismatch', 0, 'reason=dev-network-unverified'],
    ['creation-failure', 125, 'exit=125 category=container-creation-failed'],
    ['startup-failure', 128, 'exit=128 category=container-startup-failed'],
    ['timeout', 124, 'exit=124 category=timed-out-or-terminated'],
    ['unknown-error', 1, 'exit=1 category=unclassified'],
    ['incomplete-success', 1, 'exit=0 category=unclassified'],
    ['success', 0, 'auth_candidate_status=PASS'],
  ])('reports pinned candidate execution evidence (%s)', (mode, exit, expected) => {
    const mock = `
      export AUTH_CANDIDATE_SHA=${'a'.repeat(40)}
      export AUTH_CANDIDATE_DIGEST=sha256:${'b'.repeat(64)}
      read_env_value() {
        if [[ "$2" == AUTH_SERVICE_IMAGE ]]; then
          if [[ "$MODE" == staged-mismatch ]]; then echo unrelated; else
            echo ghcr.io/datrix-tech-solutions/work-phelo/auth-service:$AUTH_CANDIDATE_SHA
          fi
        else
          echo 'postgresql://private-user:private-password@private-host/test'
        fi
      }
      timeout() { shift; "$@"; }
      docker() {
        case "$1 $2" in
          'image inspect')
            if [[ "$MODE" == digest-mismatch && "$5" == *@* ]]; then
              echo 'sha256:${'d'.repeat(64)}'
            else
              echo 'sha256:${'c'.repeat(64)}'
            fi;;
          'network inspect')
            if [[ "$MODE" == network-mismatch ]]; then echo elsewhere
            else echo workphelo-dev; fi;;
          'ps --no-trunc') echo '${'a'.repeat(64)}';;
          'exec ${'a'.repeat(64)}')
            export DATABASE_URL='postgresql://private-user:private-password@private-host/test'
            if [[ "$MODE" != success ]]; then DATABASE_URL+="?schema=other"; fi
            shift 2
            "$@";;
          'create --pull')
            case "$MODE" in *-mismatch) return 70;; esac
            [[ "$*" == *'--pull never'* && "$*" == *'--env DATABASE_URL --env'* &&
               "$*" == *"@$AUTH_CANDIDATE_DIGEST"* && "$*" == *'migrate status'* &&
               "$*" != *'migrate deploy'* && "$*" != *'private-password'* ]] || return 70
            if [[ "$MODE" == creation-failure ]]; then
              echo 'private-password' >&2
              return 125
            fi
            echo '${'e'.repeat(64)}';;
          'start --attach')
            echo 'untrusted: postgresql://private-user:private-password@private-host/test'
            case "$MODE" in
              startup-failure) return 128;;
              timeout) echo 'auth_candidate_stage=container-process result=PASS'; return 124;;
              unknown-error) echo 'auth_candidate_stage=container-process result=PASS'; return 1;;
              incomplete-success) echo 'auth_candidate_stage=migrate-status result=PASS'; return 0;;
            esac
            for stage in container-process working-directory node-runtime packaged-cli prisma-initialization; do
              echo "auth_candidate_stage=$stage result=PASS"
            done
            echo 'auth_candidate_stage=migrate-status result=ENTERED'
            if [[ "$MODE" == success ]]; then
              echo 'auth_candidate_stage=migrate-status result=PASS'
            else
              echo 'auth_candidate_stage=migrate-status result=FAIL'
              echo 'auth_candidate_db_read_only=PASS'
              echo 'auth_candidate_db_history=PENDING'
              echo 'auth_candidate_db_history=private-password'
              echo 'auth_inventory_package order=1 name=20261212100000_add_analytics_reports status=PENDING checksum=${'1'.repeat(64)}'
              echo 'auth_inventory_ledger order=1 name=20261210100000_private-password status=APPLIED package=ABSENT checksum=private-password'
              echo 'auth_inventory_detail=COMPLETE'
              echo 'auth_candidate_failure=database-connectivity-or-tls'
              return 8
            fi;;
          'inspect --format') if [[ "$MODE" == startup-failure ]]; then echo startup-error; fi;;
          'rm -f') [[ "$3" == '${'e'.repeat(64)}' ]];;
          *) return 70;;
        esac
      }
    `;
    const result = spawnSync(
      'bash',
      [
        '-c',
        `source "$1"\n${mock}\nsource "$2"`,
        '_',
        join(scripts, 'deploy-common.sh'),
        join(scripts, candidateScript),
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          MODE: mode,
          AUTH_MIGRATION_INVENTORY: String(mode === 'detailed-ledger'),
        },
      },
    );
    expect(result.status).toBe(exit);
    expect(result.stdout).toContain(expected);
    expect(result.stdout + result.stderr).not.toMatch(/private-user|private-password|private-host/);
    if (mode.endsWith('mismatch')) expect(result.stdout).not.toContain('container-process');
    if (mode === 'incomplete-success')
      expect(result.stdout).not.toContain('migrate-status result=PASS');
    if (mode === 'matching-candidate') {
      expect(result.stdout).toContain('migrate-status result=FAIL');
      expect(result.stdout).toContain('auth_candidate_database_url=DIFFERENT');
      expect(result.stdout).toContain('auth_candidate_db_read_only=PASS');
      expect(result.stdout).toContain('auth_candidate_db_history=PENDING');
    }
    if (mode === 'success') expect(result.stdout).toContain('auth_candidate_database_url=MATCH');
    if (mode === 'detailed-ledger') {
      expect(result.stdout).toContain('name=20261212100000_add_analytics_reports status=PENDING');
    } else expect(result.stdout).not.toContain('auth_inventory_package');
  });

  it.each([
    ['directory', 1, 'working-directory-mismatch'],
    ['missing-package', 127, 'missing-executable-or-file'],
    ['initialization', 6, 'prisma-cli-initialization-failed'],
    ['status', 7, 'database-connectivity-or-tls'],
    ['unknown-status', 9, 'unclassified'],
    ['success', 0, 'migrate-status result=PASS'],
  ])('checks real shell worker boundaries with a disposable CLI (%s)', (mode, exit, outcome) => {
    const directory = mkdtempSync(join(realpathSync(tmpdir()), 'auth-probe-worker-'));
    try {
      const pkg = join(directory, 'node_modules/prisma');
      mkdirSync(join(pkg, 'build'), { recursive: true });
      mkdirSync(join(directory, 'prisma/migrations'), { recursive: true });
      writeFileSync(join(directory, 'prisma/schema.prisma'), 'synthetic schema');
      if (mode !== 'missing-package') {
        writeFileSync(join(pkg, 'package.json'), '{"version":"5.22.0"}');
        writeFileSync(
          join(pkg, 'build/index.js'),
          `
          const args = process.argv.slice(2).join(' ');
          if (args === 'migrate status --help') {
            if (process.env.DATABASE_URL) process.exit(50);
            if (process.env.MODE === 'initialization') process.exit(6);
          } else if (args === 'migrate status --schema ' + process.cwd() + '/prisma/schema.prisma') {
            if (!process.env.DATABASE_URL) process.exit(51);
            if (process.env.MODE === 'status') {
              console.error('Error: P1001: private-password');
              process.exit(7);
            }
            if (process.env.MODE === 'unknown-status') {
              console.error('private-password');
              console.log('auth_candidate_stage=migrate-status result=PASS');
              process.exit(9);
            }
          } else process.exit(52);
        `,
        );
      }
      const classifier = spawnSync(
        'bash',
        [
          '-c',
          'source "$1"; declare -f migration_status_category',
          '_',
          join(scripts, 'deploy-common.sh'),
        ],
        { encoding: 'utf8' },
      ).stdout;
      const worker = read(candidateScript)
        .split("<<'WORKER'\n")[1]
        .split('\nWORKER\n')[0]
        .replaceAll('/app/apps/auth-service', directory)
        .replaceAll('/app/node_modules/prisma', join(directory, 'fallback'));
      const result = spawnSync('sh', ['-c', classifier + '\n' + worker], {
        cwd: mode === 'directory' ? tmpdir() : directory,
        encoding: 'utf8',
        env: {
          ...process.env,
          MODE: mode,
          DATABASE_URL: 'postgresql://private-password@127.0.0.1:1/test',
        },
      });
      expect(result.status).toBe(exit);
      expect(result.stdout).toContain(
        mode === 'unknown-status' ? 'auth_candidate_failure=unclassified' : outcome,
      );
      expect(result.stdout + result.stderr).not.toContain('private-password');
      if (mode !== 'success') expect(result.stdout).not.toContain('migrate-status result=PASS');
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  it('checks each staged ERP service even after an earlier status failure', () => {
    const mock = `
      read_env_value() {
        if [[ "$2" == DATABASE_URL ]]; then
          echo 'postgresql://private-password@127.0.0.1:1/example'
        elif [[ "$2" == HR_SERVICE_IMAGE ]]; then
          echo 'ghcr.io/datrix-tech-solutions/work-phelo/hr-service:${'a'.repeat(40)}'
        elif [[ "$2" == ACCOUNTING_SERVICE_IMAGE ]]; then
          echo 'ghcr.io/datrix-tech-solutions/work-phelo/accounting-service@sha256:${'a'.repeat(64)}'
        else
          echo other
        fi
      }
      timeout() { shift; "$@"; }
      docker() {
        case "$1 $2" in
          'image inspect') echo 'sha256:${'b'.repeat(64)}';;
          'network inspect') echo workphelo-dev;;
          'run --rm')
            [[ "$*" == *'--pull never'* && "$*" == *'migrate status'* &&
               "$*" != *'private-password'* && "$*" != *'migrate deploy'* ]] || return 70
            if [[ "${'${!#}'}" == hr-service ]]; then
              echo 'Following migration have not yet been applied: private-password' >&2
              return 1
            fi;;
          *) return 70;;
        esac
      }
    `;
    const result = spawnSync(
      'bash',
      [
        '-c',
        `source "$1"\n${mock}\nsource "$2"`,
        '_',
        join(scripts, 'deploy-common.sh'),
        join(scripts, 'dev-erp-migration-inventory.sh'),
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('service=hr-service result=FAIL');
    expect(result.stdout).toContain('service=accounting-service result=PASS');
    expect(result.stdout).toContain('service=inventory-service result=NOT_VERIFIED');
    expect(result.stderr).toContain('category=pending-migrations');
    expect(result.stdout + result.stderr).not.toContain('private-password');
  });

  it.each([
    { staged: 'wrong-stage', image: 'match', result: 'staged-image-mismatch' },
    { staged: 'match', image: 'wrong-image', result: 'local-digest-mismatch' },
    { staged: 'match', image: 'match', result: 'hr_checksum_summary' },
  ])('requires the exact staged and local HR image before reading checksums: %j', (testCase) => {
    const sha = 'a'.repeat(40);
    const digest = 'b'.repeat(64);
    const id = 'c'.repeat(64);
    const worker = `
      set -euo pipefail
      HR_CANDIDATE_SHA=$1 HR_CANDIDATE_DIGEST=sha256:$2
      read_env_value() {
        case "$2" in
          HR_SERVICE_IMAGE) echo "ghcr.io/datrix-tech-solutions/work-phelo/hr-service:${testCase.staged === 'match' ? sha : 'wrong'}";;
          DATABASE_URL) echo 'postgresql://private-password@127.0.0.1:1/disposable?schema=hr';;
        esac
      }
      timeout() { shift; "$@"; }
      docker() {
        case "$1 $2" in
          'image inspect')
            if [[ "$*" == *'@sha256:'* ]]; then echo 'sha256:${testCase.image === 'match' ? id : digest}';
            else echo 'sha256:${id}'; fi;;
          'network inspect') echo workphelo-dev;;
          'run --rm')
            [[ "$*" == *'--pull never --read-only'* && "$*" == *'--env DATABASE_URL'* &&
               "$*" == *'--entrypoint node sha256:${id}'* && "$*" != *'private-password'* ]] || return 70
            local body
            body=$(cat)
            [[ "$body" == *'SET TRANSACTION READ ONLY'* && "$body" == *'FROM "hr"."_prisma_migrations"'* &&
               "$body" != *'migrate deploy'* && "$body" != *'SELECT *'* ]] || return 71
            echo 'raw credential private-password'
            echo 'hr_checksum_read_only=PASS'
            echo 'hr_checksum_catalog field=agreement_fks result=PASS'
            echo 'hr_checksum_row migration=20260520120000_company_agreement_signing_mvp result=MISMATCH stored=${digest} packaged=${id}'
            echo 'hr_checksum_summary completed=2 packaged=2 mismatches=1 line_endings=0 duplicate=0 pending=0 incomplete=0 rolled_back=0';;
          *) return 72;;
        esac
      }
      source "$3"
    `;
    const result = spawnSync(
      'bash',
      ['-c', worker, '_', sha, digest, join(scripts, 'dev-erp-migration-inventory.sh')],
      { encoding: 'utf8' },
    );
    const pinned = testCase.result === 'hr_checksum_summary';
    expect(result.status).toBe(pinned ? 0 : 1);
    expect(result.stdout).toContain(testCase.result);
    expect(result.stdout + result.stderr).not.toContain('private-password');
    expect(result.stdout.includes('hr_checksum_row migration=20260520120000')).toBe(pinned);
  });

  it('uses a separate pinned HR branch of the existing DEV workflow', () => {
    const workflow = readFileSync(join(root, '.github/workflows/dev-ai-bootstrap.yml'), 'utf8');
    expect(workflow).toContain('HR_CANDIDATE_SHA: ${{ inputs.hr_candidate_sha }}');
    expect(workflow).toContain('HR_CANDIDATE_DIGEST: ${{ inputs.hr_candidate_digest }}');
    expect(workflow).toMatch(
      /if \[\[ -n "\$HR_CANDIDATE_SHA" \]\]; then[\s\S]+?cat \.github\/scripts\/dev-erp-migration-inventory.sh\n\s+elif/,
    );
  });

  it('does not attempt replay or audit reads through the development database', () => {
    expect(inventory).not.toMatch(
      /migrate (deploy|dev|reset)|prisma db|readFileSync|\/leave\/|fetch\(.+openai|\.eval\(/,
    );
    const deploy = read('deploy-dev.sh');
    expect(deploy).toMatch(/if ! report_migration_status "\$service".+run --rm --no-deps/);
    expect(deploy).toContain('die "DEV recovery cannot verify applied migrations for $service"');
  });
});
