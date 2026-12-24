// Run only with a fresh disposable loopback Redis and an installed Phase 5B
// worktree. No application database, provider, credentials or real employee data.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { Test } = require('@nestjs/testing');
const {
  BullModule,
  Processor,
  WorkerHost,
  getQueueToken,
} = require('@nestjs/bullmq');
const { Queue: CandidateQueue } = require('bullmq');
const Redis = require('ioredis');

async function eventually(check, description) {
  const deadline = Date.now() + 12_000;
  do {
    if (await check()) return;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${description}`);
}

async function main() {
  const baselineRoot = process.argv[2];
  assert(baselineRoot, 'Pass the installed Phase 5B worktree path');
  const url = new URL(process.env.WORKPHELO_QUEUE_TEST_REDIS_URL ?? '');
  assert(
    url.protocol === 'redis:' &&
      url.hostname === '127.0.0.1' &&
      Number(url.port) >= 1024 &&
      url.port !== '6379' &&
      url.pathname === '/0' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    'Use a disposable Redis on an explicit non-default loopback port and DB 0',
  );

  const previous = createRequire(
    path.resolve(baselineRoot, 'apps/hr-service/package.json'),
  );
  assert.equal(previous('bullmq/package.json').version, '5.71.0');
  assert.equal(require('bullmq/package.json').version, '6.9.1');
  const { Queue: PreviousQueue, Worker: PreviousWorker } = previous('bullmq');

  const probe = new Redis(url.href, {
    lazyConnect: true,
    connectTimeout: 2000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  probe.on('error', () => {});
  try {
    await probe.connect();
    assert.equal(await probe.ping(), 'PONG');
    assert.equal(
      await probe.dbsize(),
      0,
      'Redis must be a fresh empty test instance',
    );
  } finally {
    probe.disconnect();
  }

  const name = `workphelo-resignation-upgrade-${randomUUID()}`;
  const connection = { url: url.href };
  const attempts = new Map();
  const resources = [];
  const errors = [];
  function track(resource) {
    if (typeof resource.on === 'function') {
      resource.on('error', (err) => errors.push(err));
    }
    resources.push(resource);
    return resource;
  }
  async function close(resource) {
    await resource.close();
    resources.splice(resources.indexOf(resource), 1);
  }
  const options = (jobId, removeOnComplete = false) => ({
    jobId,
    delay: 1000,
    attempts: 3,
    backoff: { type: 'exponential', delay: 100 },
    removeOnComplete,
  });

  try {
    // Persist delayed work using the exact deployed BullMQ 5 version, before
    // starting a BullMQ 6 worker via the same Nest adapter/config used by HR.
    const oldQueue = track(new PreviousQueue(name, { connection }));
    await oldQueue.waitUntilReady();
    const oldJob = await oldQueue.add(
      'notify-admin',
      { fixture: 'legacy' },
      options('legacy'),
    );
    assert.equal(await oldJob.getState(), 'delayed');
    await close(oldQueue);

    class FixtureProcessor extends WorkerHost {
      async process(job) {
        assert.equal(job.name, 'notify-admin');
        assert.equal(job.data.fixture, job.id);
        const count = (attempts.get(job.id) ?? 0) + 1;
        attempts.set(job.id, count);
        if (job.id === 'legacy' && count === 1)
          throw new Error('Intentional fixture retry');
        return { fixture: job.data.fixture };
      }
    }
    Processor(name)(FixtureProcessor);
    const module = track(
      await Test.createTestingModule({
        imports: [
          BullModule.forRoot({ connection }),
          BullModule.registerQueue({ name }),
        ],
        providers: [FixtureProcessor],
      }).compile(),
    );
    await module.init();
    const queue = module.get(getQueueToken(name));
    queue.on('error', (err) => errors.push(err));
    module.get(FixtureProcessor).worker.on('error', (err) => errors.push(err));
    await queue.waitUntilReady();
    await eventually(
      async () =>
        (await (await queue.getJob('legacy'))?.getState()) === 'completed',
      'v5 delayed job on v6 worker',
    );
    assert.equal(attempts.get('legacy'), 2);
    const legacyJob = await queue.getJob('legacy');
    assert.deepEqual(legacyJob.returnvalue, { fixture: 'legacy' });

    // A duplicate candidate job ID must not trigger a second notification.
    await queue.add(
      'notify-admin',
      { fixture: 'candidate' },
      options('candidate', true),
    );
    await queue.add(
      'notify-admin',
      { fixture: 'candidate' },
      options('candidate', true),
    );
    await eventually(
      async () =>
        attempts.get('candidate') === 1 && !(await queue.getJob('candidate')),
      'v6 deduplicated delayed job and removal',
    );
    await close(module);

    // Verify rollback can consume a job written by the candidate version.
    const newQueue = track(new CandidateQueue(name, { connection }));
    await newQueue.waitUntilReady();
    const rollbackJob = await newQueue.add(
      'notify-admin',
      { fixture: 'rollback' },
      options('rollback'),
    );
    assert.equal(await rollbackJob.getState(), 'delayed');
    await close(newQueue);
    let rollbackCount = 0;
    const oldWorker = track(
      new PreviousWorker(
        name,
        async (job) => {
          assert.equal(job.name, 'notify-admin');
          assert.equal(job.id, 'rollback');
          assert.deepEqual(job.data, { fixture: 'rollback' });
          rollbackCount++;
          return { fixture: 'rollback' };
        },
        { connection },
      ),
    );
    await oldWorker.waitUntilReady();
    const reader = track(new PreviousQueue(name, { connection }));
    await reader.waitUntilReady();
    await eventually(
      async () =>
        (await (await reader.getJob('rollback'))?.getState()) === 'completed',
      'v6 delayed job on v5 rollback worker',
    );
    assert.equal(rollbackCount, 1);
    assert.equal(errors.length, 0, 'Unexpected queue or worker errors');
    console.log(
      'PASS: BullMQ 5 → 6 delayed-job retry, duplicate suppression, removal and 6 → 5 rollback compatibility.',
    );
  } finally {
    // Only close fixture clients; never flush, purge or manipulate other queues.
    for (const resource of resources.reverse()) await resource.close();
  }
}

const deadline = setTimeout(() => {
  console.error('FAIL: queue compatibility test exceeded its time budget');
  process.exit(1);
}, 45_000);
main()
  .catch((error) => {
    console.error('FAIL:', error.message);
    process.exitCode = 1;
  })
  .finally(() => clearTimeout(deadline));
