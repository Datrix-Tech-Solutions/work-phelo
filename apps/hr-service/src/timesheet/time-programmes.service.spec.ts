/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TimeProgrammesService } from './time-programmes.service';

const user = (permissions: string[] = []) =>
  ({
    id: 'u1',
    tenantId: 't1',
    role: 'EMPLOYEE',
    permissions,
  }) as any;

const programme = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  tenantId: 't1',
  name: 'Outreach',
  sourceProjectId: null,
  clientId: null,
  clientName: null,
  clientSource: null,
  managerId: 'manager',
  startDate: null,
  endDate: null,
  budget: 1000,
  estimatedHours: 10,
  billingMethod: 'PER_PERSON',
  fixedFee: null,
  trackingMethod: null,
  trackingHours: null,
  trackingCost: null,
  alertPercent: 80,
  isArchived: false,
  members: [{ employeeId: 'member', isMember: true, hourlyRate: 50 }],
  activities: [{ id: 'a1', name: 'Field visit', completedAt: null }],
  ...over,
});

describe('TimeProgrammesService access', () => {
  let prisma: any;
  let service: TimeProgrammesService;
  const actingAs = (employeeId: string) =>
    prisma.employee.findFirst.mockResolvedValue({ id: employeeId });

  beforeEach(() => {
    prisma = {
      employee: { findFirst: jest.fn(), count: jest.fn() },
      timeProgramme: {
        findFirst: jest.fn().mockResolvedValue(programme()),
        findMany: jest.fn().mockResolvedValue([programme()]),
      },
      timeProgrammeActivity: {
        createMany: jest.fn(),
        delete: jest.fn(),
      },
      timeLog: { count: jest.fn().mockResolvedValue(0) },
    };
    service = new TimeProgrammesService(prisma);
  });

  it('limits someone without permission to their own programmes', async () => {
    actingAs('member');
    await service.findAll('t1', user());
    expect(prisma.timeProgramme.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 't1',
      OR: [
        { managerId: 'member' },
        { members: { some: { employeeId: 'member', isMember: true } } },
      ],
    });
  });

  it('shows every programme, money included, with the finances permission', async () => {
    actingAs('someone');
    const [seen] = await service.findAll(
      't1',
      user(['timesheet.finances:VIEW']),
    );
    expect(prisma.timeProgramme.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 't1',
    });
    expect(seen.budget).toBe(1000);
  });

  it('hides money from a member', async () => {
    actingAs('member');
    const [seen] = await service.findAll('t1', user());
    expect(seen.budget).toBeNull();
    expect(seen.memberRates).toEqual({});
  });

  it('shows a manager the money of their own programme, without permission', async () => {
    actingAs('manager');
    const [seen] = await service.findAll('t1', user());
    expect(seen.budget).toBe(1000);
    expect(seen.memberRates).toEqual({ member: 50 });
    expect(seen.access).toEqual({
      edit: false,
      finances: true,
      addActivities: true,
    });
  });

  it('lets a manager add activities but not edit the programme', async () => {
    actingAs('manager');
    await service.addActivities('t1', user(), 'p1', {
      names: ['Report', 'report '],
    });
    expect(
      prisma.timeProgrammeActivity.createMany.mock.calls[0][0].data,
    ).toHaveLength(1);
    await expect(
      service.update('t1', user(), 'p1', { name: 'Other' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('does not reveal a programme to someone outside it', async () => {
    actingAs('stranger');
    await expect(
      service.addActivities('t1', user(), 'p1', { names: ['Report'] }),
    ).rejects.toThrow(NotFoundException);
  });

  it('keeps money from an editor who may not see it', async () => {
    actingAs('stranger');
    await expect(
      service.update(
        't1',
        user(['timesheet.programmes:VIEW', 'timesheet.programmes:EDIT']),
        'p1',
        { budget: 5 },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('keeps an activity that has time against it', async () => {
    actingAs('stranger');
    prisma.timeLog.count.mockResolvedValue(2);
    await expect(
      service.removeActivity(
        't1',
        user(['timesheet.programmes:EDIT']),
        'p1',
        'a1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.timeProgrammeActivity.delete).not.toHaveBeenCalled();
  });
});
