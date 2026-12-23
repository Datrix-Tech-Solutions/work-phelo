import { ServiceUnavailableException } from '@nestjs/common';
import {
  APPROVAL_CODE_MAX_CHALLENGES,
  ApprovalCodeService,
} from './approval-code.service';

const USER = {
  id: 'user-1',
  tenantId: 'tenant-1',
  email: 'kofi@acme.com',
  firstName: 'Kofi',
  tenant: { name: 'Acme' },
};

const SUBJECT = {
  userId: USER.id,
  action: 'PURCHASE_ORDER',
  subjectId: 'order-1',
  subjectVersion: 'v1',
};

type Row = Record<string, any>;

/** Applies the handful of Prisma filters the service uses. */
function matches(row: Row, where: Row) {
  return Object.entries(where).every(([key, want]) => {
    if (key === 'user') return want.tenantId === USER.tenantId;
    const value = row[key];
    if (want === null || typeof want !== 'object') return value === want;
    if ('lt' in want) return value < want.lt;
    return value > want.gt;
  });
}

function makePrisma() {
  const rows: Row[] = [];
  const prisma = {
    user: {
      findFirst: async ({ where }: Row) =>
        where.id === USER.id && where.tenantId === USER.tenantId ? USER : null,
      update: jest.fn(),
    },
    actionChallenge: {
      count: async ({ where }: Row) =>
        rows.filter((row) => matches(row, where)).length,
      create: async ({ data }: Row) => {
        rows.push({
          id: `challenge-${rows.length}`,
          attempts: 0,
          usedAt: null,
          createdAt: new Date(),
          ...data,
        });
      },
      updateMany: async ({ where, data }: Row) => {
        const hits = rows.filter((row) => matches(row, where));
        for (const row of hits) {
          for (const [key, value] of Object.entries<any>(data)) {
            row[key] = value?.increment ? row[key] + value.increment : value;
          }
        }
        return { count: hits.length };
      },
      deleteMany: async () => ({ count: 0 }),
      findFirst: async ({ where }: Row) =>
        rows.find((row) => matches(row, where)) ?? null,
      findUniqueOrThrow: async ({ where }: Row) => ({
        ...rows.find((row) => matches(row, where))!,
      }),
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  };
  return prisma;
}

describe('ApprovalCodeService', () => {
  let publish: jest.Mock;
  let service: ApprovalCodeService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-22T10:00:00Z'));
    publish = jest.fn().mockResolvedValue(undefined);
    service = new ApprovalCodeService(
      makePrisma() as never,
      { notificationApprovalOtp: publish } as never,
    );
  });

  afterEach(() => jest.useRealTimers());

  const sentCode = () => publish.mock.calls.at(-1)![0].otp as string;
  const wrongCode = () => (sentCode() === '000000' ? '111111' : '000000');
  const start = async () => {
    const result = await service.start('tenant-1', {
      ...SUBJECT,
      subject: 'purchase order PO-1',
    });
    if (!result.ok) throw new Error('not started');
    return result.challengeToken;
  };
  const verify = (
    challengeToken: string,
    code = sentCode(),
    over: Partial<typeof SUBJECT> = {},
    tenantId = 'tenant-1',
  ) => service.verify(tenantId, { ...SUBJECT, ...over, challengeToken, code });

  it('emails a code that works once', async () => {
    const token = await start();
    expect(publish.mock.calls[0][0]).toMatchObject({
      email: USER.email,
      subject: 'purchase order PO-1',
    });
    await expect(verify(token)).resolves.toEqual({ ok: true });
    await expect(verify(token)).resolves.toMatchObject({ reason: 'EXPIRED' });
  });

  it.each([
    ['another user', { userId: 'user-2' }],
    ['another kind of record', { action: 'TRANSFER' }],
    ['another record', { subjectId: 'order-2' }],
    ['a record edited since', { subjectVersion: 'v2' }],
  ])('refuses a code used for %s', async (_, over) => {
    const token = await start();
    await expect(verify(token, sentCode(), over)).resolves.toMatchObject({
      reason: 'EXPIRED',
    });
  });

  it('refuses another company', async () => {
    const token = await start();
    await expect(
      verify(token, sentCode(), {}, 'tenant-2'),
    ).resolves.toMatchObject({ reason: 'EXPIRED' });
    await expect(
      service.start('tenant-2', { ...SUBJECT, subject: 'x' }),
    ).rejects.toThrow('User not found');
  });

  it('gives five guesses, then stops accepting even the right code', async () => {
    const token = await start();
    for (const attemptsLeft of [4, 3, 2, 1]) {
      await expect(verify(token, wrongCode())).resolves.toEqual({
        ok: false,
        reason: 'WRONG_CODE',
        attemptsLeft,
      });
    }
    await expect(verify(token, wrongCode())).resolves.toMatchObject({
      reason: 'EXPIRED',
    });
    await expect(verify(token)).resolves.toMatchObject({ reason: 'EXPIRED' });
  });

  it('expires after five minutes', async () => {
    const token = await start();
    jest.advanceTimersByTime(5 * 60 * 1000);
    await expect(verify(token)).resolves.toMatchObject({ reason: 'EXPIRED' });
  });

  it('voids the earlier code when a new one is asked for', async () => {
    const first = await start();
    const firstCode = sentCode();
    await start();
    await expect(verify(first, firstCode)).resolves.toMatchObject({
      reason: 'EXPIRED',
    });
  });

  it('limits how many codes are sent, then allows more later', async () => {
    for (let i = 0; i < APPROVAL_CODE_MAX_CHALLENGES; i++) await start();
    await expect(
      service.start('tenant-1', { ...SUBJECT, subject: 'x' }),
    ).resolves.toEqual({ ok: false, reason: 'LIMIT' });
    jest.advanceTimersByTime(15 * 60 * 1000);
    await expect(start()).resolves.toEqual(expect.any(String));
  });

  it('says so when the email cannot be queued', async () => {
    publish.mockRejectedValueOnce(new Error('broker down'));
    await expect(start()).rejects.toThrow(ServiceUnavailableException);
  });
});
