import {
  GoneException,
  HttpException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { LoginCodeService } from './login-code.service';

const USER = {
  id: 'user-1',
  tenantId: 'tenant-1',
  email: 'kofi@acme.com',
  firstName: 'Kofi',
  sessionVersion: 3,
};

type Row = Record<string, any>;

/** Applies the handful of Prisma filters the service uses. */
function matches(row: Row, where: Row) {
  return Object.entries(where).every(([key, want]) => {
    const value = row[key];
    if (want === null || typeof want !== 'object') return value === want;
    if ('lt' in want) return value < want.lt;
    if ('lte' in want) return value <= want.lte;
    return value > want.gt;
  });
}

function makePrisma() {
  const rows: Row[] = [];
  const find = (where: Row) => rows.find((row) => matches(row, where));
  const prisma = {
    rows,
    user: { update: jest.fn() },
    loginChallenge: {
      count: async ({ where }: Row) =>
        rows.filter((row) => matches(row, where)).length,
      create: async ({ data }: Row) => {
        rows.push({
          id: `challenge-${rows.length}`,
          attempts: 0,
          resendCount: 0,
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
      findUnique: async ({ where }: Row) => {
        const row = find(where);
        return row
          ? { ...row, user: { ...USER, tenant: { name: 'Acme' } } }
          : null;
      },
      findUniqueOrThrow: async ({ where }: Row) => ({ ...find(where)! }),
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  };
  return prisma;
}

describe('LoginCodeService', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let publish: jest.Mock;
  let service: LoginCodeService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-18T10:00:00Z'));
    prisma = makePrisma();
    publish = jest.fn().mockResolvedValue(undefined);
    service = new LoginCodeService(
      prisma as never,
      { notificationLoginOtp: publish } as never,
    );
  });

  afterEach(() => jest.useRealTimers());

  const sentCode = () => publish.mock.calls.at(-1)![0].otp as string;
  const wrongCode = () => (sentCode() === '000000' ? '111111' : '000000');
  const later = (ms: number) => jest.advanceTimersByTime(ms);
  const start = () => service.start(USER, 'Acme');

  it.each([
    [{ security: true }, { security: { emailOtp: true } }, true],
    [{ security: false }, { security: { emailOtp: true } }, false],
    [{ security: true }, { security: { emailOtp: false } }, false],
    [{}, {}, false],
  ])('is required for %j %j: %s', (moduleConfig, featureConfig, expected) => {
    expect(service.isRequired({ moduleConfig, featureConfig })).toBe(expected);
  });

  it('emails a six-digit code and stores neither code nor ticket', async () => {
    const result = await start();

    expect(sentCode()).toMatch(/^\d{6}$/);
    expect(result).toMatchObject({
      requiresMfa: true,
      maskedEmail: 'ko***@acme.com',
    });
    const stored = JSON.stringify(prisma.rows);
    expect(stored).not.toContain(result.challengeToken);
    expect(stored).not.toContain(`"${sentCode()}"`);
  });

  it('accepts the right code once only', async () => {
    const { challengeToken } = await start();

    await expect(service.verify(challengeToken, sentCode())).resolves.toEqual({
      userId: 'user-1',
      sessionVersion: 3,
    });
    await expect(
      service.verify(challengeToken, sentCode()),
    ).rejects.toBeInstanceOf(GoneException);
  });

  it('closes the sign-in after five wrong codes', async () => {
    const { challengeToken } = await start();

    for (let i = 0; i < 4; i += 1) {
      await expect(
        service.verify(challengeToken, wrongCode()),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
    await expect(
      service.verify(challengeToken, wrongCode()),
    ).rejects.toBeInstanceOf(GoneException);
    await expect(
      service.verify(challengeToken, sentCode()),
    ).rejects.toBeInstanceOf(GoneException);
  });

  it('refuses a code after five minutes', async () => {
    const { challengeToken } = await start();
    later(5 * 60 * 1000);

    await expect(
      service.verify(challengeToken, sentCode()),
    ).rejects.toBeInstanceOf(GoneException);
  });

  it('closes the earlier sign-in when a new one starts', async () => {
    const first = await start();
    const firstCode = sentCode();
    await start();

    await expect(
      service.verify(first.challengeToken, firstCode),
    ).rejects.toBeInstanceOf(GoneException);
  });

  it('limits how many sign-ins an account can start', async () => {
    for (let i = 0; i < 5; i += 1) await start();

    await expect(start()).rejects.toMatchObject({ status: 429 });
    later(15 * 60 * 1000);
    await expect(start()).resolves.toBeDefined();
  });

  it('resends after a minute, keeping the attempts already used', async () => {
    const { challengeToken } = await start();
    await expect(
      service.verify(challengeToken, wrongCode()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.resend(challengeToken)).rejects.toBeInstanceOf(
      HttpException,
    );

    later(60 * 1000);
    await service.resend(challengeToken);

    expect(publish).toHaveBeenCalledTimes(2);
    expect(prisma.rows[0].attempts).toBe(1);
    await expect(
      service.verify(challengeToken, sentCode()),
    ).resolves.toBeDefined();
  });

  it('sends at most three new codes', async () => {
    const { challengeToken } = await start();
    for (let i = 0; i < 3; i += 1) {
      later(60 * 1000);
      await service.resend(challengeToken);
    }
    later(60 * 1000);

    await expect(service.resend(challengeToken)).rejects.toMatchObject({
      status: 429,
    });
  });

  it('reports a code that could not be sent', async () => {
    publish.mockRejectedValue(new Error('broker down'));

    await expect(start()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
