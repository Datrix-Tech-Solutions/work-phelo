import { AppointmentDueCron } from './appointment-due.cron';

const row = (
  id: string,
  date: string,
  startTime: string,
  status = 'APPROVED',
) => ({
  id,
  status,
  date: new Date(`${date}T00:00:00.000Z`),
  startTime,
});

describe('AppointmentDueCron', () => {
  const prisma = { marketingAppointment: { findMany: jest.fn() } };
  const notifier = { due: jest.fn(), soon: jest.fn(), stillPending: jest.fn() };
  let cron: AppointmentDueCron;

  const sentIds = (kind: keyof typeof notifier = 'due') =>
    notifier[kind].mock.calls.map(([a]: [{ id: string }]) => a.id);

  beforeEach(() => {
    jest.resetAllMocks();
    notifier.due.mockResolvedValue(true);
    cron = new AppointmentDueCron(prisma as never, notifier as never);
  });

  it('announces only appointments whose start time has just arrived', async () => {
    prisma.marketingAppointment.findMany.mockResolvedValue([
      row('now', '2026-10-20', '09:00'),
      row('recent', '2026-10-20', '08:50'),
      row('later', '2026-10-20', '09:31'),
      row('old', '2026-10-20', '08:00'),
    ]);

    await cron.run(new Date('2026-10-20T09:00:00.000Z'));

    expect(sentIds()).toEqual(['now', 'recent']);
    expect(prisma.marketingAppointment.findMany).toHaveBeenCalledWith({
      where: {
        status: { in: ['APPROVED', 'PENDING'] },
        date: {
          gte: new Date('2026-10-20T00:00:00.000Z'),
          lte: new Date('2026-10-20T00:00:00.000Z'),
        },
      },
    });
  });

  it('reminds before an approved one and chases a pending one', async () => {
    prisma.marketingAppointment.findMany.mockResolvedValue([
      row('soon', '2026-10-20', '09:30'),
      row('pending', '2026-10-20', '10:00', 'PENDING'),
      row('pending-later', '2026-10-20', '10:01', 'PENDING'),
      row('pending-past', '2026-10-20', '09:00', 'PENDING'),
    ]);

    await cron.run(new Date('2026-10-20T09:00:00.000Z'));

    expect(sentIds('soon')).toEqual(['soon']);
    expect(sentIds('stillPending')).toEqual(['pending']);
    expect(sentIds('due')).toEqual([]);
  });

  it('looks across midnight', async () => {
    prisma.marketingAppointment.findMany.mockResolvedValue([
      row('late', '2026-10-19', '23:55'),
    ]);

    await cron.run(new Date('2026-10-20T00:05:00.000Z'));

    expect(sentIds()).toEqual(['late']);
  });

  it('sends once, and retries one that failed', async () => {
    prisma.marketingAppointment.findMany.mockResolvedValue([
      row('a', '2026-10-20', '09:00'),
    ]);
    notifier.due.mockResolvedValueOnce(false);

    await cron.run(new Date('2026-10-20T09:00:00.000Z'));
    await cron.run(new Date('2026-10-20T09:01:00.000Z'));
    await cron.run(new Date('2026-10-20T09:02:00.000Z'));

    expect(notifier.due).toHaveBeenCalledTimes(2);
  });
});
