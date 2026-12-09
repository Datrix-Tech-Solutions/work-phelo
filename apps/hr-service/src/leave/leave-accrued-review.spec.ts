import { ConflictException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { LeaveService } from './leave.service';

describe('Approving accrued leave', () => {
  const tenantId = 'tenant-1';
  const approver = {
    id: 'user-hr',
    tenantId,
    tenantSlug: 'acme',
    role: 'EMPLOYEE',
    firstName: 'Kofi',
    email: 'kofi@example.com',
    permissions: ['leave:APPROVE'],
  } as unknown as RequestUser;

  let service: LeaveService;
  let prisma: any;
  let tx: any;

  // 20 days a year on 1 March: January and February are earned, so 3 days (20 x 2 / 12, rounded down).
  const build = (opts: {
    isAccrued: boolean;
    requestDays: number;
    used?: number;
    pending?: number;
  }) => {
    jest.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z') });
    const balance = {
      id: 'b1',
      totalDays: 20,
      usedDays: opts.used ?? 0,
      pendingDays: opts.pending ?? opts.requestDays,
    };
    tx = {
      leaveRequest: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'r1' }),
      },
      leaveBalance: {
        findUnique: jest.fn().mockResolvedValue(balance),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    prisma = {
      leaveRequest: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'r1',
          tenantId,
          employeeId: 'emp-1',
          leaveTypeId: 'type-1',
          status: 'PENDING',
          startDate: new Date('2026-06-01T00:00:00Z'),
          endDate: new Date('2026-06-05T00:00:00Z'),
          totalDays: opts.requestDays,
          employee: { id: 'emp-1', hireDate: new Date('2020-01-01T00:00:00Z') },
          leaveType: {
            requiresSupportingDocument: false,
            isAccrued: opts.isAccrued,
          },
        }),
      },
      leaveBalance: { findUnique: jest.fn().mockResolvedValue(balance) },
      employee: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ firstName: 'Kofi', lastName: 'Boateng' }),
      },
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    service = new LeaveService(prisma, {} as never);
    const i = service as any;
    i.resolveEmployeeHolidayLocation = jest.fn().mockResolvedValue({});
    i.ensurePublicHolidaysSeededForLocation = jest.fn();
    i.calculateWorkingDayBreakdown = jest.fn().mockResolvedValue({
      totalDays: opts.requestDays,
      yearlyBreakdown: new Map([[2026, opts.requestDays]]),
    });
    i.notifyEmployeeOfLeaveDecision = jest.fn();
  };

  afterEach(() => jest.useRealTimers());

  it('asks first when the request is past the 3 days earned so far', async () => {
    build({ isAccrued: true, requestDays: 5 });

    const result = service.reviewRequest(tenantId, 'r1', approver, {
      action: 'APPROVED',
    });

    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(result).rejects.toMatchObject({
      response: {
        code: 'EXCEEDS_ACCRUED',
        year: 2026,
        availableDays: 3,
        requestedDays: 5,
      },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('approves once the approver confirms', async () => {
    build({ isAccrued: true, requestDays: 5 });

    await service.reviewRequest(tenantId, 'r1', approver, {
      action: 'APPROVED',
      confirmExceedsAccrued: true,
    });

    expect(tx.leaveRequest.updateMany).toHaveBeenCalled();
  });

  it('approves without a prompt when within what has been earned', async () => {
    build({ isAccrued: true, requestDays: 2 });

    await service.reviewRequest(tenantId, 'r1', approver, {
      action: 'APPROVED',
    });

    expect(tx.leaveRequest.updateMany).toHaveBeenCalled();
  });

  it('counts days already used or pending on other requests', async () => {
    // 3 earned, 2 already used, this request is 2: only 1 was left for it.
    build({ isAccrued: true, requestDays: 2, used: 2, pending: 2 });

    await expect(
      service.reviewRequest(tenantId, 'r1', approver, { action: 'APPROVED' }),
    ).rejects.toMatchObject({
      response: { availableDays: 1, requestedDays: 2 },
    });
  });

  it('never asks when the leave type is not accrued', async () => {
    build({ isAccrued: false, requestDays: 5 });

    await service.reviewRequest(tenantId, 'r1', approver, {
      action: 'APPROVED',
    });

    expect(prisma.leaveBalance.findUnique).not.toHaveBeenCalled();
    expect(tx.leaveRequest.updateMany).toHaveBeenCalled();
  });

  it('never asks when rejecting', async () => {
    build({ isAccrued: true, requestDays: 5 });

    await service.reviewRequest(tenantId, 'r1', approver, {
      action: 'REJECTED',
    });

    expect(tx.leaveRequest.updateMany).toHaveBeenCalled();
  });

  it('turning accrual off only changes the leave type, no balances or requests', async () => {
    build({ isAccrued: true, requestDays: 5 });
    prisma.leaveType = {
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'type-1', daysAllowed: 20, isAccrued: true }),
      update: jest.fn().mockResolvedValue({ id: 'type-1', isAccrued: false }),
    };
    prisma.leaveRequest.count = jest.fn().mockResolvedValue(3);
    prisma.leaveBalance.findMany = jest.fn();
    prisma.leaveBalance.update = jest.fn();

    await service.updateLeaveType(tenantId, 'type-1', { isAccrued: false });

    expect(prisma.leaveType.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isAccrued: false }),
      }),
    );
    expect(prisma.leaveBalance.findMany).not.toHaveBeenCalled();
    expect(prisma.leaveBalance.update).not.toHaveBeenCalled();
  });
});
