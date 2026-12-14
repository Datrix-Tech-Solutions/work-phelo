import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { OWN_LEAVE_PROOF_SECONDS } from '@work-phelo/config';
import Redis from 'ioredis';

const namespace = 'own-leave:replay:';
const redisUser = 'own-leave-replay';
// Cover the full proof lifetime with up to ten seconds of relative clock skew.
const nonceTtlMs = (OWN_LEAVE_PROOF_SECONDS + 2 * 5 + 10) * 1_000;

// EVAL requires write access to every declared key. This fixed, read-only
// marker is checked by the nested GET ACL on the pinned standalone server.
const claimScript = `
  local server = redis.call('INFO', 'server')
  local memory = redis.call('INFO', 'memory')
  local runId = string.match(server, '\\r\\nrun_id:([a-f0-9]+)\\r\\n')
  local policy = string.match(memory, '\\r\\nmaxmemory_policy:([^\\r\\n]+)\\r\\n')
  local limit = tonumber(string.match(memory, '\\r\\nmaxmemory:(%d+)\\r\\n'))
  if runId ~= ARGV[1] or policy ~= 'noeviction' or not limit or limit == 0 then
    return 0
  end
  if redis.acl_check_cmd('SET', '${namespace}epoch', '') or
     redis.acl_check_cmd('DEL', '${namespace}epoch') or
     redis.acl_check_cmd('FLUSHDB') or
     redis.call('GET', '${namespace}epoch') ~= ARGV[2] then
    return 0
  end
  if redis.call('SET', KEYS[1], '1', 'PX', ARGV[3], 'NX') then
    return 1
  end
  return 0
`;

@Injectable()
export class OwnLeaveReplayService implements OnModuleDestroy {
  private state?: {
    redis: Redis;
    connected: Promise<void>;
    runId: string;
    marker: string;
  };

  async claim(reference: string): Promise<boolean> {
    if (!/^[a-f0-9]{64}$/.test(reference)) return false;
    try {
      const { redis, connected, runId, marker } = this.state ?? this.connect();
      await connected;
      return (
        (await redis.eval(
          claimScript,
          1,
          namespace + 'claim:' + reference,
          runId,
          marker,
          nonceTtlMs,
        )) === 1
      );
    } catch {
      return false;
    }
  }

  private connect() {
    const url = new URL(process.env.OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL ?? '');
    const runId = process.env.OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID;
    const marker = process.env.OWN_LEAVE_PROTOTYPE_REPLAY_EPOCH;
    if (
      !['redis:', 'rediss:'].includes(url.protocol) ||
      !url.hostname ||
      url.username !== redisUser ||
      !url.password ||
      !['', '/', '/0'].includes(url.pathname) ||
      url.search ||
      url.hash ||
      !runId ||
      !/^[a-f0-9]{40}$/.test(runId) ||
      !marker ||
      !/^[a-f0-9]{64}$/.test(marker)
    )
      throw new Error('Own-leave replay configuration is invalid');

    const redis = new Redis(url.href, {
      lazyConnect: true,
      enableOfflineQueue: false,
      enableReadyCheck: false,
      disableClientInfo: true,
      autoResendUnfulfilledCommands: false,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
      connectTimeout: 350,
      commandTimeout: 350,
    });
    redis.on('error', () => undefined);
    const connected = redis.connect().then(async () => {
      if ((await redis.acl('WHOAMI')) !== redisUser) {
        redis.disconnect();
        throw new Error('Own-leave replay identity is invalid');
      }
    });
    this.state = { redis, connected, runId, marker };
    return this.state;
  }

  onModuleDestroy() {
    this.state?.redis.disconnect();
  }
}
