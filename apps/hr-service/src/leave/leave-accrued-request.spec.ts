import { BadRequestException, ConflictException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { LeaveService } from './leave.service';

describe('Requesting accrued leave', () => {
  const tenantId = 'tenant-1';
  const user = {
    id: 'user-ama',
    tenantId,
    tenantSlug: 'acme',
    role: 'EMPLOYEE',
    permissions: [],
  } as unknown as RequestUser;
  const employee = {
    id: 'emp-1',
    userId: user.id,
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    gender: 'FEMALE',
    hireDate: new Date('2020-01-01T00:00:00Z'),
    managerId: null,
    departmentId: 'dept-1',
  };
  const dto = {
    leaveTypeId: 'type-1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
  };

  let service: LeaveService;
  let prisma: any;
  let tx: any;

  const build = (isAccrued: boolean, balance: object) => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      leaveBalance: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ usedDays: 0, pendingDays: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      leaveRequest: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'r1', ...data }),
          ),
      },
    };
    prisma = {
      employee: { findFirst: jest.fn().mockResolvedValue(employee) },
      leaveType: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'type-1',
          name: 'Annual',
          applicableTo: [],
          applicableGenders: [],
          requiresSupportingDocument: false,
          isAccrued,
        }),
      },
      leaveRequest: { findFirst: jest.fn().mockResolvedValue(null) },
      leaveBalance: {
        findUnique: jest.fn().mockResolvedValue({ id: 'b1', ...balance }),
      },
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    service = new LeaveService(prisma, {} as never);
    const i = service as any;
    i.resolveEmployeeHolidayLocation = jest.fn().mockResolvedValue({});
    i.ensurePublicHolidaysSeededForLocation = jest.fn();
    i.calculateWorkingDayBreakdown = jest.fn().mockResolvedValue({
      totalDays: 5,
      yearlyBreakdown: new Map([[2026, 5]]),
    });
    i.resolveLeaveNotificationRecipients = jest
      .fn()
      .mockResolvedValue({ manager: null, approvers: [] });
    jest
      .spyOn(i, 'notifyStakeholdersOfLeaveRequest')
      .mockResolvedValue(undefined);
    jest.useFakeTimers().setSystemTime(new Date('2026-03-10T12:00:00Z'));
  };

  afterEach(() => jest.useRealTimers());

  it('asks for confirmation before going past what has been earned', async () => {
    // 21 days, 2 months done = 3 earned; 5 requested.
    build(true, {
      totalDays: 21,
      usedDays: 0,
      pendingDays: 0,
      remainingDays: 21,
    });

    const error = await service
      .createRequest(tenantId, user, dto)
      .catch((e) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({
      code: 'EXCEEDS_ACCRUED',
      availableDays: 3,
      requestedDays: 5,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('goes ahead past the earned days once confirmed', async () => {
    build(true, {
      totalDays: 21,
      usedDays: 0,
      pendingDays: 0,
      remainingDays: 21,
    });

    await service.createRequest(tenantId, user, {
      ...dto,
      confirmExceedsAccrued: true,
    });

    expect(tx.leaveBalance.updateMany).toHaveBeenCalled();
  });

  it('still refuses past the whole allowance, confirmed or not', async () => {
    build(true, {
      totalDays: 21,
      usedDays: 18,
      pendingDays: 0,
      remainingDays: 3,
    });

    await expect(
      service.createRequest(tenantId, user, {
        ...dto,
        confirmExceedsAccrued: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows a request within what has been earned', async () => {
    // 60 days, 2 months done = 10 earned.
    build(true, {
      totalDays: 60,
      usedDays: 0,
      pendingDays: 0,
      remainingDays: 60,
    });

    await service.createRequest(tenantId, user, dto);

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.leaveBalance.updateMany).toHaveBeenCalled();
  });

  it('asks again when a concurrent request used the earned days first', async () => {
    build(true, {
      totalDays: 60,
      usedDays: 0,
      pendingDays: 0,
      remainingDays: 60,
    });
    tx.leaveBalance.findUnique.mockResolvedValue({
      usedDays: 0,
      pendingDays: 8,
    });

    await expect(
      service.createRequest(tenantId, user, dto),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.leaveRequest.create).not.toHaveBeenCalled();
  });

  it('leaves other leave types on the stored remaining days', async () => {
    build(false, {
      totalDays: 21,
      usedDays: 0,
      pendingDays: 0,
      remainingDays: 21,
    });

    await service.createRequest(tenantId, user, dto);

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.leaveBalance.updateMany).toHaveBeenCalled();
  });

  it('reports earned and available days with the balances', async () => {
    build(true, {});
    prisma.leaveBalance.findMany = jest.fn().mockResolvedValue([
      {
        year: 2026,
        totalDays: 21,
        usedDays: 1,
        pendingDays: 0,
        remainingDays: 20,
        leaveType: { isAccrued: true },
      },
      {
        year: 2026,
        totalDays: 10,
        usedDays: 0,
        pendingDays: 0,
        remainingDays: 10,
        leaveType: { isAccrued: false },
      },
    ]);

    const result = await service.getLeaveBalances(tenantId, 'emp-1');

    expect(result[0]).toMatchObject({ accruedDays: 3, availableDays: 2 });
    expect(result[1]).toMatchObject({ accruedDays: 10, availableDays: 10 });
  });
});
