/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { BadRequestException } from '@nestjs/common';
import { TimeReportsService } from './time-reports.service';

const user = (permissions: string[] = []) =>
  ({ id: 'u1', tenantId: 't1', role: 'EMPLOYEE', permissions }) as any;

const QUERY = { from: '2026-03-01', to: '2026-03-31' };
const PAYROLL = ['payroll:RUN', 'payroll:EDIT'];

/** An approved stretch of time, in hours. */
const log = (
  employeeId: string,
  programmeId: string,
  hours: number,
  over: Record<string, unknown> = {},
) => ({
  employeeId,
  programmeId,
  date: new Date('2026-03-10T00:00:00.000Z'),
  startMinute: 540,
  endMinute: 540 + hours * 60,
  employee: { firstName: employeeId, lastName: 'Mensah' },
  programme: {
    name: programmeId === 'pa' ? 'Project A' : 'Project B',
    managerId: null,
  },
  ...over,
});

const person = (id: string, salary: number, currency: string | null) => ({
  id,
  basicSalary: salary,
  payrollGroup: currency ? { configuration: { currency } } : null,
});

describe('TimeReportsService', () => {
  let prisma: any;
  let service: TimeReportsService;

  /** `visible` is what the report lists; `month` is all the people's approved time that month. */
  const given = (
    visible: any[],
    employees: any[] = [],
    month: any[] = visible,
  ) => {
    prisma.timeLog.findMany
      .mockResolvedValueOnce(visible)
      .mockResolvedValueOnce(month);
    prisma.employee.findMany.mockResolvedValue(employees);
  };

  beforeEach(() => {
    prisma = {
      employee: {
        findFirst: jest.fn().mockResolvedValue({ id: 'me' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      timeLog: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new TimeReportsService(prisma);
  });

  it('counts approved time only', async () => {
    await service.byUser('t1', user(['timesheet.entries:VIEW']), QUERY);
    expect(prisma.timeLog.findMany.mock.calls[0][0].where.submission).toEqual({
      is: { submission: { status: 'APPROVED' } },
    });
  });

  it('refuses a backwards or very long stretch', async () => {
    await expect(
      service.byUser('t1', user(), { from: '2026-03-05', to: '2026-03-01' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.byUser('t1', user(), { from: '2020-01-01', to: '2026-03-01' }),
    ).rejects.toThrow('shorter');
  });

  describe('by user', () => {
    const all = user(['timesheet.entries:VIEW']);

    it('lists each person’s hours by project, with no cost without payroll access', async () => {
      prisma.timeLog.findMany.mockResolvedValue([
        log('ama', 'pa', 4),
        log('ama', 'pb', 2),
      ]);
      const report = await service.byUser('t1', all, QUERY);
      expect(report.projects.map((p) => p.name)).toEqual([
        'Project A',
        'Project B',
      ]);
      expect(report.people).toEqual([
        {
          employeeId: 'ama',
          name: 'ama Mensah',
          minutes: 360,
          byProject: { pa: 240, pb: 120 },
        },
      ]);
      expect('cost' in report.people[0]).toBe(false);
      // The salary was never even read.
      expect(prisma.employee.findMany).not.toHaveBeenCalled();
    });

    it('needs both running and editing payroll to see cost', async () => {
      prisma.timeLog.findMany.mockResolvedValue([log('ama', 'pa', 4)]);
      for (const only of ['payroll:RUN', 'payroll:EDIT']) {
        const report = await service.byUser(
          't1',
          user(['timesheet.entries:VIEW', only]),
          QUERY,
        );
        expect('cost' in report.people[0]).toBe(false);
      }
    });

    it('spreads the salary over the month’s approved time', async () => {
      // 10 approved hours in the month, 4 of them on project A: 4/10 of 1000 and 6/10 across both.
      const visible = [log('ama', 'pa', 4), log('ama', 'pb', 6)];
      given(visible, [person('ama', 1000, 'GHS')]);
      const report = await service.byUser(
        't1',
        user(['timesheet.entries:VIEW', ...PAYROLL]),
        QUERY,
      );
      expect(report.people[0].cost).toEqual([
        { currency: 'GHS', amount: 1000 },
      ]);
      expect(report.people[0].costIncomplete).toBe(false);
    });

    it('spreads over time on projects the report doesn’t show too', async () => {
      // Ama also worked 5 hours elsewhere, so the 5 listed hours cost half of 1000.
      given(
        [log('ama', 'pa', 5)],
        [person('ama', 1000, 'GHS')],
        [log('ama', 'pa', 5), log('ama', 'pb', 5)],
      );
      const report = await service.byUser(
        't1',
        user(['timesheet.entries:VIEW', ...PAYROLL]),
        QUERY,
      );
      expect(report.people[0].cost).toEqual([{ currency: 'GHS', amount: 500 }]);
    });

    it('keeps currencies apart and flags people with no payroll group', async () => {
      given(
        [log('ama', 'pa', 1), log('kofi', 'pa', 1), log('esi', 'pa', 1)],
        [
          person('ama', 100, 'GHS'),
          person('kofi', 200, 'USD'),
          person('esi', 300, null),
        ],
      );
      const report = await service.byUser(
        't1',
        user(['timesheet.entries:VIEW', ...PAYROLL]),
        QUERY,
      );
      const byName = Object.fromEntries(
        report.people.map((p) => [p.employeeId, p]),
      );
      expect(byName.ama.cost).toEqual([{ currency: 'GHS', amount: 100 }]);
      expect(byName.kofi.cost).toEqual([{ currency: 'USD', amount: 200 }]);
      expect(byName.esi.cost).toEqual([]);
      expect(byName.esi.costIncomplete).toBe(true);
    });

    it('shows someone without permission their own and their projects’ time', async () => {
      await service.byUser('t1', user(), QUERY);
      expect(prisma.timeLog.findMany.mock.calls[0][0].where.OR).toEqual([
        { employeeId: 'me' },
        { programme: { managerId: 'me' } },
      ]);
    });
  });

  describe('by project', () => {
    it('shows hours without cost to someone without the finances permission', async () => {
      prisma.timeLog.findMany.mockResolvedValue([
        log('ama', 'pa', 2),
        log('kofi', 'pa', 3),
      ]);
      const rows = await service.byProject(
        't1',
        user(['timesheet.entries:VIEW', ...PAYROLL]),
        QUERY,
      );
      expect(rows).toEqual([
        { programmeId: 'pa', name: 'Project A', minutes: 300 },
      ]);
      expect(prisma.employee.findMany).not.toHaveBeenCalled();
    });

    it('adds each project’s cost with the finances permission', async () => {
      const visible = [
        log('ama', 'pa', 4),
        log('ama', 'pb', 6),
        log('kofi', 'pa', 5),
      ];
      given(visible, [person('ama', 1000, 'GHS'), person('kofi', 500, 'GHS')]);
      const rows = await service.byProject(
        't1',
        user(['timesheet.finances:VIEW']),
        QUERY,
      );
      expect(rows.map((r) => [r.name, r.minutes, r.cost])).toEqual([
        ['Project A', 540, [{ currency: 'GHS', amount: 900 }]],
        ['Project B', 360, [{ currency: 'GHS', amount: 600 }]],
      ]);
    });

    it('lets a manager see the cost of their own project only', async () => {
      const mine = { programme: { name: 'Project A', managerId: 'me' } };
      given(
        [log('ama', 'pa', 2, mine), log('ama', 'pb', 2)],
        [person('ama', 400, 'GHS')],
      );
      const rows = await service.byProject('t1', user(), QUERY);
      const [a, b] = rows;
      // Her 4 hours that month split evenly, so project A costs half of 400.
      expect(a.cost).toEqual([{ currency: 'GHS', amount: 200 }]);
      expect('cost' in b).toBe(false);
    });
  });
});
