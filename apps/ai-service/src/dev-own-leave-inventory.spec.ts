import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

  it.each([
    ['matching-candidate', 'auth_candidate_status=FAIL'],
    ['staged-mismatch', 'reason=staged-image-mismatch'],
    ['digest-mismatch', 'reason=local-digest-mismatch'],
    ['network-mismatch', 'reason=dev-network-unverified'],
  ])('runs only the pinned staged Auth candidate (%s)', (mode, expected) => {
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
          'run --rm')
            [[ "$MODE" == matching-candidate ]] || return 70
            [[ "$*" == *'--pull never'* && "$*" == *'--env DATABASE_URL --env'* &&
               "$*" == *"@$AUTH_CANDIDATE_DIGEST"* && "$*" == *'migrate status'* &&
               "$*" != *'migrate deploy'* && "$*" != *'private-password'* ]] || return 70
            echo 'Error: P1001: private-password' >&2
            return 8;;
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
        join(scripts, 'dev-auth-candidate-status.sh'),
      ],
      { encoding: 'utf8', env: { ...process.env, MODE: mode } },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(expected);
    expect(result.stdout + result.stderr).not.toMatch(/private-user|private-password|private-host/);
    if (mode === 'matching-candidate')
      expect(result.stderr).toContain('exit=8 category=database-connectivity-or-tls');
    else expect(result.stderr).toBe('');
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
