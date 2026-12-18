import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { MarketingCalendarProvider as Provider } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarOAuthClient } from './calendar-oauth.client';
import { CalendarTokenCipher } from './calendar-token.cipher';
import { CalendarService } from './calendar.service';

const user = { id: 'user-1', tenantId: 'tenant-1' } as RequestUser;

interface Row {
  provider: Provider;
  tenantId: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
}

describe('CalendarService', () => {
  const env = process.env;
  const table = {
    findUnique: jest.fn(),
    upsert: jest.fn<Promise<object>, [{ create: Row }]>(),
    deleteMany: jest.fn(),
  };
  const cipher = new CalendarTokenCipher();
  const service = new CalendarService(
    { marketingCalendarConnection: table } as unknown as PrismaService,
    new CalendarOAuthClient(),
    cipher,
  );
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {
      ...env,
      CALENDAR_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      CALENDAR_OAUTH_REDIRECT_URL: 'https://app.test/calendar/callback',
      GOOGLE_CALENDAR_CLIENT_ID: 'google-id',
      GOOGLE_CALENDAR_CLIENT_SECRET: 'google-secret',
      MICROSOFT_CALENDAR_CLIENT_ID: '',
      MICROSOFT_CALENDAR_CLIENT_SECRET: 'microsoft-secret',
    };
    fetchMock = jest.spyOn(global, 'fetch');
    table.upsert.mockImplementation(({ create }) =>
      Promise.resolve({ ...create, updatedAt: new Date() }),
    );
  });

  afterAll(() => {
    process.env = env;
    jest.restoreAllMocks();
  });

  const stateFrom = (url: string) =>
    new URL(url).searchParams.get('state') ?? '';

  const tokenReply = (body: object, status = 200) =>
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

  const grant = {
    access_token: 'access-secret',
    refresh_token: 'refresh-secret',
    expires_in: 3600,
    scope: 'openid https://www.googleapis.com/auth/calendar.events',
    id_token: `x.${Buffer.from('{"email":"ama@example.com"}').toString('base64url')}.y`,
  };

  it('tells only administrators what a provider is missing', async () => {
    table.findUnique.mockResolvedValue(null);
    const admin = { ...user, role: 'TENANT_ADMIN' } as RequestUser;
    const { setupIssues } = await service.status(admin);
    expect(setupIssues).toEqual({
      GOOGLE: [],
      MICROSOFT: ['MICROSOFT_CALENDAR_CLIENT_ID'],
    });
    expect(JSON.stringify(setupIssues)).not.toContain('google-secret');
  });

  it('says whether the key is missing or the wrong size, without showing it', async () => {
    const admin = { ...user, role: 'TENANT_ADMIN' } as RequestUser;
    table.findUnique.mockResolvedValue(null);

    delete process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
    let issues = (await service.status(admin)).setupIssues?.GOOGLE;
    expect(issues).toEqual(['CALENDAR_TOKEN_ENCRYPTION_KEY is not set']);

    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = '"short-secret-value"';
    issues = (await service.status(admin)).setupIssues?.GOOGLE;
    expect(issues?.[0]).toContain('is set but is not a 32-byte key');
    expect(JSON.stringify(issues)).not.toContain('short-secret-value');
  });

  it('accepts a key with stray whitespace around it', async () => {
    process.env.CALENDAR_TOKEN_ENCRYPTION_KEY = ` ${'a'.repeat(64)}\n`;
    table.findUnique.mockResolvedValue(null);
    const status = await service.status(user);
    expect(status.providers.GOOGLE).toBe(true);
  });

  it('reports only the providers that are set up', async () => {
    table.findUnique.mockResolvedValue(null);
    await expect(service.status(user)).resolves.toEqual({
      connection: null,
      providers: { GOOGLE: true, MICROSOFT: false },
      setupIssues: null,
    });
    expect(() => service.start(user, Provider.MICROSOFT)).toThrow(
      ServiceUnavailableException,
    );
  });

  it('stores encrypted tokens for the caller and returns none of them', async () => {
    const state = stateFrom(service.start(user, Provider.GOOGLE).url);
    tokenReply(grant);

    const result = await service.complete(user, { code: 'code', state });

    const { create } = table.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ tenantId: 'tenant-1', userId: 'user-1' });
    expect(create.refreshToken).not.toContain('refresh-secret');
    expect(cipher.decrypt(create.refreshToken)).toBe('refresh-secret');
    expect(result).toEqual({
      provider: 'GOOGLE',
      accountEmail: 'ama@example.com',
      connectedAt: expect.any(Date) as Date,
    });
  });

  it.each([
    ['another user', { ...user, id: 'user-2' }],
    ['another tenant', { ...user, tenantId: 'tenant-2' }],
  ])('rejects a state issued to %s', async (_label, other) => {
    const state = stateFrom(service.start(user, Provider.GOOGLE).url);
    await expect(
      service.complete(other, { code: 'code', state }),
    ).rejects.toThrow(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an expired or altered state', async () => {
    const state = stateFrom(service.start(user, Provider.GOOGLE).url);
    await expect(
      service.complete(user, {
        code: 'code',
        state: `${state.startsWith('A') ? 'B' : 'A'}${state.slice(1)}`,
      }),
    ).rejects.toThrow(BadRequestException);

    jest.spyOn(Date, 'now').mockReturnValue(new Date('2099-01-01').getTime());
    await expect(
      service.complete(user, { code: 'code', state }),
    ).rejects.toThrow(BadRequestException);
    jest.spyOn(Date, 'now').mockRestore();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['the provider refuses the code', { error: 'invalid_grant' }, 400],
    ['calendar access was unticked', { ...grant, scope: 'openid' }, 200],
    ['there is no refresh token', { ...grant, refresh_token: undefined }, 200],
  ])('saves nothing when %s', async (_label, body, status) => {
    const state = stateFrom(service.start(user, Provider.GOOGLE).url);
    tokenReply(body, status);
    await expect(
      service.complete(user, { code: 'code', state }),
    ).rejects.toThrow(BadRequestException);
    expect(table.upsert).not.toHaveBeenCalled();
  });

  it('deletes the connection and revokes the Google grant', async () => {
    table.findUnique.mockResolvedValue({
      id: 'row-1',
      provider: Provider.GOOGLE,
      refreshToken: cipher.encrypt('refresh-secret'),
    });
    tokenReply({});

    await service.disconnect(user);

    expect(table.deleteMany).toHaveBeenCalledWith({
      where: { id: 'row-1', tenantId: 'tenant-1', userId: 'user-1' },
    });
    const [, init] = fetchMock.mock.calls[0] as [
      string,
      { body: URLSearchParams },
    ];
    expect(init.body.toString()).toBe('token=refresh-secret');
  });
});
