/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { ForbiddenException } from '@nestjs/common';
import { TimeEntriesService } from './time-entries.service';
import { TimeLocksService } from './time-locks.service';

const user = (permissions: string[] = []) =>
  ({
    id: 'u1',
    tenantId: 't1',
    role: 'EMPLOYEE',
    permissions,
  }) as any;

const day = new Date('2026-03-02T00:00:00.000Z');
const log = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  employeeId: 'me',
  programmeId: 'p1',
  activityId: 'a1',
  activity: { name: 'Field visit' },
  date: day,
  startMinute: 540,
  endMinute: 600,
  createdAt: day,
  ...over,
});
const entry = (over: Record<string, unknown> = {}) => ({
  programmeId: 'p1',
  activity: 'Field visit',
  startTime: '09:00',
  endTime: '10:00',
  ...over,
});

describe('TimeEntriesService', () => {
  let tx: any;
  let prisma: any;
  let service: TimeEntriesService;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn(),
      timeLog: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        create: jest.fn().mockResolvedValue(log()),
        update: jest.fn().mockResolvedValue(log()),
      },
      timeDayLock: { count: jest.fn().mockResolvedValue(0) },
      timeSubmissionEntry: { count: jest.fn().mockResolvedValue(0) },
      timeProgramme: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            managerId: null,
            isArchived: false,
            members: [{ employeeId: 'me' }],
          },
        ]),
      },
      timeProgrammeActivity: {
        upsert: jest.fn().mockResolvedValue({ id: 'a1', name: 'Field visit' }),
      },
    };
    prisma = {
      employee: { findFirst: jest.fn().mockResolvedValue({ id: 'me' }) },
      timeLog: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((run) => run(tx)),
    };
    service = new TimeEntriesService(prisma);
  });

  const save = (entries = [entry()], replaces?: string[]) =>
    service.save('t1', user(), { date: '2026-03-02', entries, replaces });

  it('shows someone without permission their own time and what they manage', async () => {
    await service.findAll('t1', user());
    expect(prisma.timeLog.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 't1',
      OR: [{ employeeId: 'me' }, { programme: { managerId: 'me' } }],
    });
  });

  it.each(['timesheet.entries:VIEW', 'timesheet.finances:VIEW'])(
    'shows everyone’s time with %s',
    async (permission) => {
      await service.findAll('t1', user([permission]));
      expect(prisma.timeLog.findMany.mock.calls[0][0].where).toEqual({
        tenantId: 't1',
      });
    },
  );

  it('saves a day as the caller’s own time', async () => {
    await save();
    expect(tx.timeLog.create.mock.calls[0][0].data).toMatchObject({
      employeeId: 'me',
      activityId: 'a1',
      startMinute: 540,
      endMinute: 600,
    });
  });

  it('changes nothing on a locked day', async () => {
    tx.timeDayLock.count.mockResolvedValue(1);
    await expect(save()).rejects.toThrow('This day is locked');
    expect(tx.timeLog.create).not.toHaveBeenCalled();
  });

  it('refuses time that overlaps what is already logged', async () => {
    tx.timeLog.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ startMinute: 570, endMinute: 630 }]);
    await expect(save()).rejects.toThrow('already logged');
  });

  it('refuses two entries covering the same time', async () => {
    await expect(
      save([entry(), entry({ startTime: '09:30', endTime: '11:00' })]),
    ).rejects.toThrow('same time');
  });

  it('will not replace an entry that is not the caller’s', async () => {
    await expect(save([entry()], ['someone-elses'])).rejects.toThrow(
      'has changed',
    );
    expect(tx.timeLog.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses a project the caller is not on', async () => {
    tx.timeProgramme.findMany.mockResolvedValue([
      { id: 'p1', managerId: null, isArchived: false, members: [] },
    ]);
    await expect(save()).rejects.toThrow('no longer on it');
  });

  it('refuses new time on a completed activity but lets an edit keep it', async () => {
    tx.timeProgrammeActivity.upsert.mockResolvedValue({
      id: 'a1',
      name: 'Field visit',
      completedAt: day,
    });
    await expect(save()).rejects.toThrow('is completed');
    tx.timeLog.findMany
      .mockResolvedValueOnce([log()])
      .mockResolvedValueOnce([]);
    await expect(save([entry({ id: 'l1' })], ['l1'])).resolves.toHaveLength(1);
    expect(tx.timeLog.update).toHaveBeenCalled();
  });

  it('removes a replaced entry that is no longer listed', async () => {
    tx.timeLog.findMany
      .mockResolvedValueOnce([log(), log({ id: 'l2' })])
      .mockResolvedValueOnce([]);
    await save([entry({ id: 'l1' })], ['l1', 'l2']);
    expect(tx.timeLog.deleteMany.mock.calls[0][0].where.id).toEqual({
      in: ['l2'],
    });
  });

  it('changes nothing in time that is waiting for approval or approved', async () => {
    tx.timeLog.findMany.mockResolvedValueOnce([log()]);
    tx.timeSubmissionEntry.count.mockResolvedValue(1);
    await expect(save([entry({ id: 'l1' })], ['l1'])).rejects.toThrow(
      'approved or rejected',
    );
    expect(tx.timeLog.update).not.toHaveBeenCalled();
    expect(tx.timeLog.deleteMany).not.toHaveBeenCalled();
  });

  it('says whether each entry is held for approval', async () => {
    prisma.timeLog.findMany.mockResolvedValue([
      log({ submission: { submission: { status: 'PENDING' } } }),
      log({ id: 'l2', submission: null }),
    ]);
    const entries = await service.findAll('t1', user());
    expect(entries.map((e) => e.approval)).toEqual(['PENDING', null]);
  });

  it('lets only someone with the permission lock days', async () => {
    const locks = new TimeLocksService(prisma);
    await expect(
      locks.set('t1', user(), {
        employeeIds: ['me'],
        days: ['2026-03-02'],
        locked: true,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
