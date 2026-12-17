import { HourlyAlertsCron } from './hourly-alerts.cron';
import { MarketingNotifier } from './marketing-notifier.service';
import { ReminderDueCron } from './reminder-due.cron';

const NOW = new Date('2026-10-20T09:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('MarketingNotifier', () => {
  const rabbit = { inAppCreateMany: jest.fn() };
  const notifier = new MarketingNotifier(rabbit as never);
  const alert = {
    tenantId: 't1',
    key: 'k',
    type: 'X',
    title: 'T',
    message: 'M',
    link: '/l',
    entityType: 'e',
    entityId: '1',
  };

  beforeEach(() => jest.resetAllMocks());

  it('sends once per person with a stable event id', async () => {
    await expect(notifier.send(['a', 'a', null, 'b'], alert)).resolves.toBe(
      true,
    );

    const [events] = rabbit.inAppCreateMany.mock.calls[0] as [
      { eventId: string }[],
    ];
    expect(events.map((e) => e.eventId)).toEqual(['k:a', 'k:b']);
  });

  it('reports a failure without throwing', async () => {
    rabbit.inAppCreateMany.mockRejectedValue(new Error('down'));

    await expect(notifier.send(['a'], alert)).resolves.toBe(false);
  });
});

describe('ReminderDueCron', () => {
  const prisma = { marketingProspectFollowUp: { findMany: jest.fn() } };
  const notifier = { send: jest.fn() };

  it('tells the current assignee, once', async () => {
    notifier.send.mockResolvedValue(true);
    prisma.marketingProspectFollowUp.findMany.mockResolvedValue([
      {
        id: 'r1',
        tenantId: 't1',
        dueAt: NOW,
        note: 'Call back',
        prospect: { companyName: 'Acme', assignedUserId: 'old' },
        client: { companyName: 'Acme', assignedUserId: 'owner' },
      },
    ]);
    const cron = new ReminderDueCron(prisma as never, notifier as never);

    await cron.run(NOW);
    await cron.run(NOW);

    expect(notifier.send).toHaveBeenCalledTimes(1);
    expect(notifier.send).toHaveBeenCalledWith(
      ['owner'],
      expect.objectContaining({ message: 'Acme: Call back' }),
    );
  });
});

describe('HourlyAlertsCron', () => {
  const prisma = {
    marketingFleetVehicle: { findMany: jest.fn() },
    marketingSalesTarget: { findMany: jest.fn() },
    marketingSmsWallet: { findMany: jest.fn() },
    marketingSmsCreditLedgerEntry: { findFirst: jest.fn() },
  };
  const notifier = { send: jest.fn(), holders: jest.fn() };
  const targets = { invoiceRows: jest.fn() };
  let cron: HourlyAlertsCron;

  beforeEach(() => {
    jest.resetAllMocks();
    notifier.send.mockResolvedValue(true);
    notifier.holders.mockResolvedValue(['manager']);
    cron = new HourlyAlertsCron(
      prisma as never,
      notifier as never,
      targets as never,
    );
  });

  it('warns about papers by how close they are to expiring', async () => {
    prisma.marketingFleetVehicle.findMany.mockResolvedValue([
      {
        id: 'v1',
        tenantId: 't1',
        assetId: 'A-1',
        make: 'Toyota',
        model: 'Hilux',
        insuranceExpiryDate: day('2026-10-25'),
        safetyCertificateExpiresOn: day('2026-10-01'),
      },
    ]);

    await cron.vehicleDocuments(NOW);

    expect(
      notifier.send.mock.calls.map(
        ([, a]: [unknown, { key: string }]) => a.key,
      ),
    ).toEqual([
      'vehicle-doc:v1:INSURANCE:2026-10-25:week',
      'vehicle-doc:v1:SAFETY_CERTIFICATE:2026-10-01:expired',
    ]);
  });

  it('warns once per top-up, and not for a wallet that never had credits', async () => {
    prisma.marketingSmsWallet.findMany.mockResolvedValue([
      { id: 'w1', tenantId: 't1', availableCredits: 5 },
      { id: 'w2', tenantId: 't2', availableCredits: 0 },
    ]);
    prisma.marketingSmsCreditLedgerEntry.findFirst.mockImplementation(
      ({ where }: { where: { walletId: string } }) =>
        Promise.resolve(where.walletId === 'w1' ? { id: 'grant-1' } : null),
    );

    await cron.lowSmsCredits();
    await cron.lowSmsCredits();

    expect(notifier.send).toHaveBeenCalledTimes(1);
  });

  it('announces reached and ending targets, and skips the rest', async () => {
    const target = (id: string, userId: string, endDate: string) => ({
      id,
      tenantId: 't1',
      userId,
      productId: null,
      createdByUserId: 'boss',
      name: id,
      amount: '100',
      startDate: day('2026-10-01'),
      endDate: day(endDate),
    });
    prisma.marketingSalesTarget.findMany.mockResolvedValue([
      target('reached', 'a', '2026-10-31'),
      target('ending', 'b', '2026-10-22'),
      target('running', 'b', '2026-10-31'),
    ]);
    targets.invoiceRows.mockResolvedValue([
      {
        amount: '150',
        productId: null,
        createdAt: day('2026-10-05'),
        clientId: 'c1',
        client: { assignedUserId: 'a' },
      },
    ]);

    await cron.salesTargets(NOW);

    expect(
      notifier.send.mock.calls.map(
        ([, a]: [unknown, { type: string }]) => a.type,
      ),
    ).toEqual(['SALES_TARGET_REACHED', 'SALES_TARGET_ENDING']);
  });
});
