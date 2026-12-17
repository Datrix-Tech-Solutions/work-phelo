import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarOAuthClient } from './calendar-oauth.client';
import { CalendarSyncService } from './calendar-sync.service';
import { CalendarTokenCipher } from './calendar-token.cipher';
import { GoogleCalendarClient } from './google-calendar.client';
import { OutlookCalendarClient } from './outlook-calendar.client';

const user = { id: 'ama', tenantId: 'tenant-1' } as RequestUser;

const appointment = (overrides: object = {}) => ({
  id: 'appt-1',
  tenantId: 'tenant-1',
  prospectName: 'Accra Brewing Co.',
  date: new Date('2099-10-20T00:00:00Z'),
  startTime: '23:30',
  endTime: null,
  marketerUserId: 'ama',
  marketerName: 'Ama Mensah',
  managerUserId: null,
  managerName: null,
  comment: null,
  status: 'PENDING',
  ...overrides,
});

describe('CalendarSyncService', () => {
  const env = process.env;
  const appointments = { findFirst: jest.fn(), findMany: jest.fn() };
  const events = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    upsert: jest.fn(),
    deleteMany: jest.fn(),
  };
  const connections = { findUnique: jest.fn(), updateMany: jest.fn() };
  const cipher = new CalendarTokenCipher();
  const oauth = new CalendarOAuthClient();
  const outlook = new OutlookCalendarClient();
  const google = new GoogleCalendarClient();
  const service = new CalendarSyncService(
    {
      marketingAppointment: appointments,
      marketingCalendarEvent: events,
      marketingCalendarConnection: connections,
    } as unknown as PrismaService,
    oauth,
    cipher,
    outlook,
    google,
  );
  let create: jest.SpyInstance;
  let update: jest.SpyInstance;
  let remove: jest.SpyInstance;

  const connect = (overrides: object = {}) =>
    connections.findUnique.mockResolvedValue({
      id: 'conn-1',
      tenantId: 'tenant-1',
      provider: 'MICROSOFT',
      accessToken: cipher.encrypt('access'),
      refreshToken: cipher.encrypt('refresh'),
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      ...overrides,
    });
  const linked = { id: 'link-1', provider: 'MICROSOFT', externalEventId: 'ev' };
  const changed = () => service.appointmentChanged('tenant-1', 'appt-1');

  beforeAll(() => {
    process.env = { ...env, CALENDAR_TOKEN_ENCRYPTION_KEY: 'b'.repeat(64) };
  });
  afterAll(() => {
    process.env = env;
  });

  beforeEach(() => {
    jest.resetAllMocks();
    create = jest.spyOn(outlook, 'create').mockResolvedValue('new-ev');
    update = jest.spyOn(outlook, 'update').mockResolvedValue(true);
    remove = jest.spyOn(outlook, 'delete').mockResolvedValue();
    appointments.findFirst.mockResolvedValue(appointment());
    events.findMany.mockResolvedValue([]);
    events.findUnique.mockResolvedValue(null);
    connect();
  });

  it('adds a tentative event for a new booking and remembers it', async () => {
    await changed();

    expect(create).toHaveBeenCalledWith(
      'access',
      expect.objectContaining({
        tentative: true,
        start: new Date('2099-10-20T23:30:00Z'),
        end: new Date('2099-10-21T00:30:00Z'),
      }),
      'conn-1:appt-1',
    );
    expect(events.upsert).toHaveBeenCalledTimes(1);
  });

  it('updates the existing event instead of adding another', async () => {
    events.findUnique.mockResolvedValue(linked);
    await changed();
    expect(update).toHaveBeenCalledWith('access', 'ev', expect.anything());
    expect(create).not.toHaveBeenCalled();
  });

  it('replaces an event the user deleted', async () => {
    events.findUnique.mockResolvedValue(linked);
    update.mockResolvedValue(false);
    await changed();
    expect(create).toHaveBeenCalledWith('access', expect.anything(), undefined);
  });

  it.each(['CANCELLED', 'REJECTED'])('removes a %s one', async (status) => {
    appointments.findFirst.mockResolvedValue(appointment({ status }));
    events.findUnique.mockResolvedValue(linked);
    await changed();
    expect(remove).toHaveBeenCalledWith('access', 'ev');
    expect(events.deleteMany).toHaveBeenCalled();
  });

  it.each([
    ['PENDING', 1],
    ['APPROVED', 2],
  ])('writes a %s appointment to %i calendars', async (status, count) => {
    appointments.findFirst.mockResolvedValue(
      appointment({ status, managerUserId: 'abena' }),
    );
    await changed();
    expect(create).toHaveBeenCalledTimes(count);
  });

  it('does nothing without a calendar connection', async () => {
    connections.findUnique.mockResolvedValue(null);
    await changed();
    expect(create).not.toHaveBeenCalled();
  });

  it('writes to Google Calendar for a Gmail connection', async () => {
    connect({ provider: 'GOOGLE' });
    const googleCreate = jest.spyOn(google, 'create').mockResolvedValue('g-ev');
    await changed();
    expect(googleCreate).toHaveBeenCalledWith(
      'access',
      expect.anything(),
      'conn-1:appt-1',
    );
    expect(create).not.toHaveBeenCalled();
    expect(events.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          provider: 'GOOGLE',
          externalEventId: 'g-ev',
        }) as object,
      }),
    );
  });

  it('adds a new event when the saved one is in the other calendar', async () => {
    connect({ provider: 'GOOGLE' });
    events.findUnique.mockResolvedValue(linked); // written to Outlook earlier
    const googleCreate = jest.spyOn(google, 'create').mockResolvedValue('g');
    await changed();
    expect(update).not.toHaveBeenCalled();
    expect(googleCreate).toHaveBeenCalled();
  });

  it('never throws into the booking', async () => {
    create.mockRejectedValue(new Error('Graph is down'));
    await expect(changed()).resolves.toBeUndefined();
    expect(events.upsert).not.toHaveBeenCalled();
  });

  it('runs two quick changes one after the other', async () => {
    let saved: object | null = null;
    events.findUnique.mockImplementation(() => Promise.resolve(saved));
    events.upsert.mockImplementation(() => {
      saved = linked;
      return Promise.resolve(linked);
    });
    await Promise.all([changed(), changed()]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('refreshes an expired token and saves the new one', async () => {
    connect({ tokenExpiresAt: new Date(0) });
    const refresh = jest.spyOn(oauth, 'refresh').mockResolvedValue({
      accessToken: 'fresh',
      refreshToken: 'next',
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await changed();
    expect(refresh).toHaveBeenCalledWith('MICROSOFT', 'refresh');
    expect(create).toHaveBeenCalledWith(
      'fresh',
      expect.anything(),
      expect.anything(),
    );
    expect(connections.updateMany).toHaveBeenCalled();
  });

  it('asks the user to reconnect when access was withdrawn', async () => {
    connect({ tokenExpiresAt: new Date(0) });
    jest.spyOn(oauth, 'refresh').mockResolvedValue(null);
    await expect(service.syncMine(user)).rejects.toThrow('connect again');
  });

  it('counts what the Sync button did, scoped to the caller', async () => {
    appointments.findMany.mockResolvedValue([
      appointment(),
      appointment({ id: 'appt-2' }),
    ]);
    create.mockRejectedValueOnce(new Error('nope'));

    await expect(service.syncMine(user)).resolves.toEqual({
      synced: 1,
      removed: 0,
      failed: 1,
    });
    expect(events.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: 'tenant-1', userId: 'ama' },
      }),
    );
  });
});
