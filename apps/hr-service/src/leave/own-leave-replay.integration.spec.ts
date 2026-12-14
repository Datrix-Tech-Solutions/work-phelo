import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Redis from 'ioredis';
import type { PrismaService } from '../prisma/prisma.service';
import { OwnLeaveAssistanceService } from './own-leave-assistance.service';
import { OwnLeaveReplayService } from './own-leave-replay.service';

const url = process.env.OWN_LEAVE_DISPOSABLE_REDIS_URL;
const fixtureSuite = url ? describe : describe.skip;
const markerKey = 'own-leave:replay:epoch';
const account = 'own-leave-replay';
const reference = () => randomBytes(32).toString('hex');

fixtureSuite('own-leave replay on disposable Redis', () => {
  let admin: Redis;
  let workers: OwnLeaveReplayService[];
  let originalRunId: string;
  let marker: string;

  beforeAll(async () => {
    if (url !== 'redis://127.0.0.1:54419/0')
      throw new Error('Use only the documented disposable Redis fixture');
    admin = new Redis(url, {
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: () => null,
      commandTimeout: 1_000,
    });
    admin.on('error', () => undefined);
    await admin.connect();
    if ((await admin.dbsize()) !== 0 || (await admin.acl('GETUSER', account)))
      throw new Error('Own-leave Redis fixture must be blank');
    originalRunId = (await admin.info('server')).match(
      /^run_id:([a-f0-9]{40})\r?$/m,
    )![1];
    const password = randomBytes(32).toString('hex');
    marker = reference();
    await admin.acl(
      'SETUSER',
      account,
      'on',
      '>' + password,
      'resetkeys',
      '%R~' + markerKey,
      '%RW~own-leave:replay:claim:*',
      '-@all',
      '+eval',
      '+info',
      '+get',
      '+set',
      '+acl|whoami',
    );
    jest.replaceProperty(process, 'env', {
      ...process.env,
      OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL: `redis://${account}:${password}@127.0.0.1:54419/0`,
      OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID: originalRunId,
      OWN_LEAVE_PROTOTYPE_REPLAY_EPOCH: marker,
      OWN_LEAVE_PROTOTYPE_TENANT_ID: 'synthetic-tenant',
      OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID:
        '1d53ef21-b6c1-4c0a-96e9-24e2f46cf3c1',
      JWT_SECRET: 'synthetic-audit-key',
    });
  });

  beforeEach(async () => {
    workers = [];
    await admin.set(markerKey, marker);
  });

  afterEach(() => {
    workers?.forEach((worker) => worker.onModuleDestroy());
    process.env.OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID = originalRunId;
  });

  afterAll(() => {
    admin?.disconnect();
    jest.restoreAllMocks();
  });

  const worker = () => {
    const replay = new OwnLeaveReplayService();
    workers.push(replay);
    return replay;
  };

  it('admits one concurrent HR read across separate clients and audit directories', async () => {
    const nonce = randomUUID();
    const actor = { id: 'synthetic-user', tenantId: 'synthetic-tenant' };
    const database = {
      $transaction: jest.fn(async () => ({
        status: 'available',
        year: 2026,
        availableDays: 0,
        asOf: '2026-12-14T00:00:00.000Z',
      })),
    };
    const folders = await Promise.all(
      [1, 2].map(() => mkdtemp(join(tmpdir(), 'own-leave-replay-'))),
    );
    try {
      await Promise.all(
        folders.map((folder) =>
          writeFile(join(folder, 'audit.jsonl'), '', { mode: 0o600 }),
        ),
      );
      const results = await Promise.allSettled(
        folders.map((folder) => {
          process.env.OWN_LEAVE_PROTOTYPE_STATE_DIR = folder;
          return new OwnLeaveAssistanceService(
            database as unknown as PrismaService,
            worker(),
          ).read(actor, nonce);
        }),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(database.$transaction).toHaveBeenCalledTimes(1);
      const hash = createHash('sha256').update(nonce).digest('hex');
      expect(
        await admin.pttl('own-leave:replay:claim:' + hash),
      ).toBeGreaterThan(20_000);
      await expect(worker().claim(hash)).resolves.toBe(false);
    } finally {
      await Promise.all(
        folders.map((folder) => rm(folder, { recursive: true })),
      );
    }
  });

  it('restricts the HR credential to nonce keys and read-only marker access', async () => {
    const restricted = new Redis(
      process.env.OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL!,
      {
        enableReadyCheck: false,
        disableClientInfo: true,
        retryStrategy: () => null,
      },
    );
    restricted.on('error', () => undefined);
    try {
      await expect(restricted.set(markerKey, marker)).rejects.toThrow('NOPERM');
      await expect(restricted.get('unrelated:erp:key')).rejects.toThrow(
        'NOPERM',
      );
      await expect(restricted.del(markerKey)).rejects.toThrow('NOPERM');
      await expect(
        restricted.eval(
          "return redis.call('SET', ARGV[1], 'bad')",
          0,
          markerKey,
        ),
      ).rejects.toThrow(/permission/i);
      await expect(restricted.flushdb()).rejects.toThrow('NOPERM');
    } finally {
      restricted.disconnect();
    }
  });

  it('fails closed if the HR identity can overwrite the marker', async () => {
    const replay = worker();
    await expect(replay.claim(reference())).resolves.toBe(true);
    await admin.acl('SETUSER', account, '%RW~' + markerKey);
    try {
      await expect(replay.claim(reference())).resolves.toBe(false);
    } finally {
      await admin.acl(
        'SETUSER',
        account,
        'resetkeys',
        '%R~' + markerKey,
        '%RW~own-leave:replay:claim:*',
      );
    }
  });

  it('denies claims when the epoch marker is missing or replaced', async () => {
    const replay = worker();
    await expect(replay.claim(reference())).resolves.toBe(true);
    await admin.del(markerKey);
    await expect(replay.claim(reference())).resolves.toBe(false);
    await admin.set(markerKey, reference());
    await expect(replay.claim(reference())).resolves.toBe(false);
  });

  it('rejects a different server process even if the marker matches', async () => {
    process.env.OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID = '0'.repeat(40);
    await expect(worker().claim(reference())).resolves.toBe(false);
  });

  it('rejects an evicting or unbounded Redis', async () => {
    const replay = worker();
    await admin.config('SET', 'maxmemory-policy', 'allkeys-lru');
    try {
      await expect(replay.claim(reference())).resolves.toBe(false);
    } finally {
      await admin.config('SET', 'maxmemory-policy', 'noeviction');
    }
    await admin.config('SET', 'maxmemory', '0');
    try {
      await expect(replay.claim(reference())).resolves.toBe(false);
    } finally {
      await admin.config('SET', 'maxmemory', '32mb');
    }
  });

  it('fails closed after connection loss without reconnecting', async () => {
    const replay = worker();
    await expect(replay.claim(reference())).resolves.toBe(true);
    await admin.client('KILL', 'USER', account);
    await expect(replay.claim(reference())).resolves.toBe(false);
    await expect(replay.claim(reference())).resolves.toBe(false);
  });
});
