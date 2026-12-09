import { BadRequestException, ConflictException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { LeaveService } from './leave.service';

describe('Ending an approved leave early', () => {
  const tenantId = 'tenant-1';
  const approver = {
    id: 'user-hr',
    tenantId,
    tenantSlug: 'acme',
    role: 'EMPLOYEE',
    permissions: ['leave:APPROVE'],
  } as unknown as RequestUser;
  const dto = { note: 'Called back to work' };
  // Mon 1 Jun 2026 to Fri 5 Jun 2026
  const approved = {
    id: 'request-1',
    tenantId,
    employeeId: 'emp-1',
    leaveTypeId: 'type-1',
    status: 'APPROVED',
    startDate: new Date('2026-06-01T00:00:00.000Z'),
    endDate: new Date('2026-06-05T00:00:00.000Z'),
    totalDays: 5,
    leaveType: { name: 'Annual Leave' },
  };

  let service: LeaveService;
  let prisma: any;
  let tx: any;

  /** Real calendar counting (Mon-Fri, no holidays), UTC. */
  const countDays = (start: Date, end: Date) => {
    const by = new Map<number, number>();
    let total = 0;
    const d = new Date(start);
    while (d <= end) {
      const dow = d.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        by.set(d.getUTCFullYear(), (by.get(d.getUTCFullYear()) ?? 0) + 1);
        total += 1;
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return { totalDays: total, yearlyBreakdown: by };
  };

  const revokeOn = (
    isoDay: string,
    overrides: Record<string, unknown> = {},
  ) => {
    jest.useFakeTimers({ now: new Date(`${isoDay}T17:45:00.000Z`) });
    prisma.leaveRequest.findFirst.mockResolvedValue({
      ...approved,
      ...overrides,
    });
    return service.revokeRequest(tenantId, 'request-1', approver, dto);
  };

  beforeEach(() => {
    tx = {
      leaveRequest: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'request-1' }),
      },
      leaveBalance: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma = {
      leaveRequest: { findFirst: jest.fn() },
      employee: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ firstName: 'Kofi', lastName: 'Boateng' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    service = new LeaveService(prisma, {} as never);
    const internals = service as any;
    internals.resolveEmployeeHolidayLocation = jest.fn().mockResolvedValue({});
    internals.ensurePublicHolidaysSeededForLocation = jest.fn();
    internals.calculateWorkingDayBreakdown = jest.fn(
      (_t: string, s: Date, e: Date) => Promise.resolve(countDays(s, e)),
    );
    internals.notifyEmployeeOfLeaveRevocation = jest.fn();
  });

  afterEach(() => jest.useRealTimers());

  it('keeps Mon and Tue as used and returns Wed-Fri when revoked on Wednesday', async () => {
    const result = await revokeOn('2026-06-03');

    expect(result.daysUsed).toBe(2);
    expect(result.daysRefunded).toBe(3);
    expect(tx.leaveBalance.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ year: 2026 }),
        data: {
          usedDays: { decrement: 3 },
          remainingDays: { increment: 3 },
        },
      }),
    );
    const data = tx.leaveRequest.updateMany.mock.calls[0][0].data;
    expect(data.status).toBe('APPROVED');
    expect(data.totalDays).toBe(2);
    expect(data.endDate.toISOString()).toBe('2026-06-02T00:00:00.000Z');
    expect(data.originalTotalDays).toBe(5);
    expect(data.originalEndDate).toEqual(approved.endDate);
  });

  it('stores the approver name with the revoke', async () => {
    await revokeOn('2026-06-03');
    const data = tx.leaveRequest.updateMany.mock.calls[0][0].data;
    expect(data.revokedBy).toBe('user-hr');
    expect(data.revokedByName).toBe('Kofi Boateng');
  });

  it('takes nothing when revoked on the first day, whatever the time', async () => {
    const result = await revokeOn('2026-06-01');

    expect(result.daysUsed).toBe(0);
    expect(result.daysRefunded).toBe(5);
    const data = tx.leaveRequest.updateMany.mock.calls[0][0].data;
    expect(data.status).toBe('CANCELLED');
    expect(data.totalDays).toBe(0);
    expect(data.endDate).toBeUndefined();
  });

  it('returns the full leave when revoked before it starts', async () => {
    const result = await revokeOn('2026-05-20');

    expect(result.daysUsed).toBe(0);
    expect(result.daysRefunded).toBe(5);
    expect(tx.leaveRequest.updateMany.mock.calls[0][0].data.status).toBe(
      'CANCELLED',
    );
  });

  it('counts only working days: a weekend before the cut-off is not charged', async () => {
    // Fri 5 Jun - Fri 12 Jun = 6 working days, revoked Mon 8 Jun: Fri kept, Mon-Fri returned
    const result = await revokeOn('2026-06-08', {
      startDate: new Date('2026-06-05T00:00:00.000Z'),
      endDate: new Date('2026-06-12T00:00:00.000Z'),
      totalDays: 6,
    });

    expect(result.daysUsed).toBe(1);
    expect(result.daysRefunded).toBe(5);
  });

  it('splits the refund across years', async () => {
    // Wed 30 Dec 2026 - Tue 5 Jan 2027 (5 working days), revoked Thu 31 Dec: Wed kept
    const result = await revokeOn('2026-12-31', {
      startDate: new Date('2026-12-30T00:00:00.000Z'),
      endDate: new Date('2027-01-05T00:00:00.000Z'),
      totalDays: 5,
    });

    expect(result.daysUsed).toBe(1);
    const years = tx.leaveBalance.updateMany.mock.calls.map(
      (c: any[]) => c[0].where.year,
    );
    expect([...years].sort()).toEqual([2026, 2027]);
  });

  it('refuses when the leave has already ended', async () => {
    await expect(revokeOn('2026-06-06')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'REJECTED', 'CANCELLED'])(
    'refuses a %s request',
    async (status) => {
      await expect(revokeOn('2026-06-03', { status })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    },
  );

  it('does not refund twice when another change wins the race', async () => {
    tx.leaveRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(revokeOn('2026-06-03')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.leaveBalance.updateMany).not.toHaveBeenCalled();
  });

  it('is limited to the tenant and needs the approve permission', async () => {
    await revokeOn('2026-06-03');
    expect(prisma.leaveRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'request-1', tenantId } }),
    );

    const noPerm = { ...approver, permissions: [] } as unknown as RequestUser;
    await expect(
      service.revokeRequest(tenantId, 'request-1', noPerm, dto),
    ).rejects.toThrow();
  });

  it('still succeeds when a balance row is missing', async () => {
    tx.leaveBalance.updateMany.mockResolvedValue({ count: 0 });
    const result = await revokeOn('2026-06-03');
    expect(result.daysRefunded).toBe(3);
  });

  describe('reviewer names on listed requests', () => {
    const row = (over: Record<string, unknown>) => ({
      approvedBy: null,
      approvedByName: null,
      rejectedBy: null,
      rejectedByName: null,
      revokedBy: null,
      revokedByName: null,
      ...over,
    });

    it('fills names for older rows with one lookup, and keeps stored names', async () => {
      prisma.employee.findMany.mockResolvedValue([
        { userId: 'u-old', firstName: 'Ama', lastName: 'Mensah' },
      ]);
      const out = await (service as any).withReviewerNames(tenantId, [
        row({ approvedBy: 'u-old' }),
        row({ approvedBy: 'u-new', approvedByName: 'Stored Name' }),
        row({ rejectedBy: 'u-old' }),
        row({ approvedBy: 'u-admin' }),
      ]);

      expect(prisma.employee.findMany).toHaveBeenCalledTimes(1);
      expect(out[0].approvedByName).toBe('Ama Mensah');
      expect(out[1].approvedByName).toBe('Stored Name');
      expect(out[2].rejectedByName).toBe('Ama Mensah');
      expect(out[3].approvedByName).toBeNull();
    });

    it('makes no lookup when every name is already stored', async () => {
      await (service as any).withReviewerNames(tenantId, [
        row({ approvedBy: 'u', approvedByName: 'X' }),
      ]);
      expect(prisma.employee.findMany).not.toHaveBeenCalled();
    });
  });
});
