/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TimeApprovalsService } from './time-approvals.service';
import { submissionPeriod } from './time-days';

const user = (permissions: string[] = []) =>
  ({ id: 'u1', tenantId: 't1', role: 'EMPLOYEE', permissions }) as any;

const submission = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  employeeId: 'me',
  employee: { firstName: 'Ama', lastName: 'Mensah' },
  frequency: 'WEEKLY',
  periodFrom: new Date('2026-03-01T00:00:00.000Z'),
  periodTo: new Date('2026-03-07T00:00:00.000Z'),
  minutes: 120,
  status: 'PENDING',
  submittedAt: new Date('2026-03-06T10:00:00.000Z'),
  decidedAt: null,
  ...over,
});

const logOn = (id: string, date: string, minutes = 60) => ({
  id,
  date: new Date(`${date}T00:00:00.000Z`),
  startMinute: 540,
  endMinute: 540 + minutes,
});

describe('submissionPeriod', () => {
  it('runs a week from Sunday to Saturday', () => {
    expect(submissionPeriod('WEEKLY', '2026-03-04')).toEqual({
      from: '2026-03-01',
      to: '2026-03-07',
    });
    // A Sunday starts its own week.
    expect(submissionPeriod('WEEKLY', '2026-03-01').from).toBe('2026-03-01');
  });

  it('covers a whole month, and a single day', () => {
    expect(submissionPeriod('MONTHLY', '2026-02-10')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(submissionPeriod('DAILY', '2026-02-10')).toEqual({
      from: '2026-02-10',
      to: '2026-02-10',
    });
  });
});

describe('TimeApprovalsService', () => {
  let tx: any;
  let prisma: any;
  let service: TimeApprovalsService;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn(),
      timeLog: { findMany: jest.fn().mockResolvedValue([]) },
      timeSubmission: {
        create: jest.fn(async ({ data }) =>
          submission({
            minutes: data.minutes,
            periodFrom: data.periodFrom,
            periodTo: data.periodTo,
          }),
        ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(1),
        findUniqueOrThrow: jest.fn().mockResolvedValue(submission()),
      },
      timeSubmissionEntry: { deleteMany: jest.fn() },
    };
    prisma = {
      employee: { findFirst: jest.fn().mockResolvedValue({ id: 'me' }) },
      timeApprovalSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(async ({ create }) => create),
      },
      timeSubmission: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((run) => run(tx)),
    };
    service = new TimeApprovalsService(prisma);
  });

  describe('frequency', () => {
    it('is weekly until one is set', async () => {
      await expect(service.settings('t1')).resolves.toEqual({
        frequency: 'WEEKLY',
      });
    });

    it('can be set only with the permission', async () => {
      await expect(
        service.setFrequency('t1', user(), { frequency: 'DAILY' }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.setFrequency('t1', user(['timesheet.approvals:EDIT']), {
          frequency: 'DAILY',
        }),
      ).resolves.toEqual({ frequency: 'DAILY' });
    });
  });

  describe('listing', () => {
    it('shows someone without permission only their own', async () => {
      await service.findAll('t1', user());
      expect(prisma.timeSubmission.findMany.mock.calls[0][0].where).toEqual({
        tenantId: 't1',
        employeeId: 'me',
      });
    });

    it('shows everyone’s with the permission, unless only mine is asked for', async () => {
      const viewer = user(['timesheet.approvals:VIEW']);
      await service.findAll('t1', viewer, { status: 'pending' });
      expect(prisma.timeSubmission.findMany.mock.calls[0][0].where).toEqual({
        tenantId: 't1',
        status: 'PENDING',
      });
      await service.findAll('t1', viewer, { mine: true, status: 'history' });
      expect(prisma.timeSubmission.findMany.mock.calls[1][0].where).toEqual({
        tenantId: 't1',
        employeeId: 'me',
        status: { in: ['APPROVED', 'REJECTED'] },
      });
    });
  });

  describe('submitting', () => {
    it('bundles the unsubmitted time of each week asked for', async () => {
      tx.timeLog.findMany.mockResolvedValue([
        logOn('a', '2026-03-02'),
        logOn('b', '2026-03-04', 90),
        logOn('c', '2026-03-10'),
      ]);
      const created = await service.submit('t1', user(), {
        from: '2026-03-02',
        to: '2026-03-10',
      });

      const where = tx.timeLog.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ employeeId: 'me', submission: null });
      // Whole weeks: Sunday the 1st to Saturday the 14th.
      expect(where.date.gte.toISOString()).toContain('2026-03-01');
      expect(where.date.lte.toISOString()).toContain('2026-03-14');

      expect(tx.timeSubmission.create).toHaveBeenCalledTimes(2);
      const [first, second] = tx.timeSubmission.create.mock.calls.map(
        (c: any) => c[0].data,
      );
      expect(first).toMatchObject({ employeeId: 'me', minutes: 150 });
      expect(first.entries.create).toEqual([{ logId: 'a' }, { logId: 'b' }]);
      expect(second).toMatchObject({ minutes: 60 });
      expect(created).toHaveLength(2);
    });

    it('says so when there is nothing to submit', async () => {
      await expect(
        service.submit('t1', user(), { from: '2026-03-02', to: '2026-03-02' }),
      ).rejects.toThrow('no time left');
      expect(tx.timeSubmission.create).not.toHaveBeenCalled();
    });

    it('refuses a backwards or very long stretch', async () => {
      await expect(
        service.submit('t1', user(), { from: '2026-03-05', to: '2026-03-01' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.submit('t1', user(), { from: '2024-01-01', to: '2026-03-01' }),
      ).rejects.toThrow('shorter');
    });

    it('needs an employee record', async () => {
      prisma.employee.findFirst.mockResolvedValue(null);
      await expect(
        service.submit('t1', user(), { from: '2026-03-02', to: '2026-03-02' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('deciding', () => {
    const approver = user(['timesheet.approvals:EDIT']);

    it('needs the permission', async () => {
      await expect(
        service.decide('t1', user(), 's1', 'APPROVED'),
      ).rejects.toThrow(ForbiddenException);
      expect(tx.timeSubmission.updateMany).not.toHaveBeenCalled();
    });

    it('keeps the time held when approving', async () => {
      await service.decide('t1', approver, 's1', 'APPROVED');
      expect(tx.timeSubmission.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: 's1', tenantId: 't1', status: 'PENDING' },
        data: { status: 'APPROVED', decidedByUserId: 'u1' },
      });
      expect(tx.timeSubmissionEntry.deleteMany).not.toHaveBeenCalled();
    });

    it('gives the time back when rejecting', async () => {
      await service.decide('t1', approver, 's1', 'REJECTED', ' Wrong project ');
      expect(tx.timeSubmission.updateMany.mock.calls[0][0].data).toMatchObject({
        decisionReason: 'Wrong project',
      });
      expect(tx.timeSubmissionEntry.deleteMany).toHaveBeenCalledWith({
        where: { submissionId: 's1' },
      });
    });

    it('needs a reason to reject, and keeps none for an approval', async () => {
      await expect(
        service.decide('t1', approver, 's1', 'REJECTED', '  '),
      ).rejects.toThrow('why');
      expect(tx.timeSubmission.updateMany).not.toHaveBeenCalled();
      await service.decide('t1', approver, 's1', 'APPROVED', 'ignored');
      expect(tx.timeSubmission.updateMany.mock.calls[0][0].data).toMatchObject({
        decisionReason: null,
      });
    });

    it('decides a submission only once', async () => {
      tx.timeSubmission.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.decide('t1', approver, 's1', 'REJECTED', 'Wrong project'),
      ).rejects.toThrow(ConflictException);
      expect(tx.timeSubmissionEntry.deleteMany).not.toHaveBeenCalled();
    });

    it('says when it does not exist', async () => {
      tx.timeSubmission.updateMany.mockResolvedValue({ count: 0 });
      tx.timeSubmission.count.mockResolvedValue(0);
      await expect(
        service.decide('t1', approver, 'nope', 'APPROVED'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
