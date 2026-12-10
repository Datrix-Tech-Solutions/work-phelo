import { PrismaService } from '../prisma/prisma.service';
import { REPORT_DATASETS, getReportDataset } from './report-catalog';
import {
  EMPLOYEE_FILTER,
  describeCatalog,
  employeeDataset,
  listEmployees,
  runBlock,
  validateBlock,
} from './report-engine';

const keysFor = (...rules: string[]) =>
  describeCatalog(REPORT_DATASETS, (rule) => rules.includes(rule)).map(
    (dataset) => dataset.key,
  );

/** A Prisma stand-in that records each query and returns no rows. */
const recordingPrisma = () => {
  const queries: { where: Record<string, unknown> }[] = [];
  const findMany = jest.fn((query: { where: Record<string, unknown> }) => {
    queries.push(query);
    return Promise.resolve([]);
  });
  const prisma = new Proxy({}, { get: () => ({ findMany }) });
  return { prisma: prisma as unknown as PrismaService, queries };
};

describe('report catalog access', () => {
  it('offers only employee data without any other permission', () => {
    expect(keysFor()).toEqual(['employees']);
  });

  it.each([
    ['attendance:VIEW', ['attendance']],
    ['leave:VIEW', ['leave', 'leaveBalances']],
    ['leave:APPROVE', ['leave', 'leaveBalances']],
    ['payroll:VIEW', ['payroll', 'payrollLines']],
    ['timesheet.entries:VIEW', ['timeEntries']],
    ['timesheet.finances:VIEW', ['timeEntries']],
    ['projects:VIEW', ['projectTasks']],
    ['project-tasks:VIEW', ['projectTasks']],
    ['recruitment.candidates:VIEW', ['applications']],
    ['appraisals:VIEW', ['appraisals']],
    ['offboarding:EDIT', ['exits']],
    ['assets:VIEW', ['assets']],
  ])('opens %s data only to its holders', (rule, extra) => {
    expect(keysFor(rule)).toEqual(['employees', ...extra]);
  });

  it('does not treat self-service rules as access to everyone', () => {
    expect(
      keysFor('leave-self:VIEW', 'self-appraisals:VIEW', 'resignations:CREATE'),
    ).toEqual(['employees']);
  });

  it('refuses to run a block on data the user cannot see', () => {
    expect(() =>
      validateBlock(
        { dataset: 'leave', columns: ['employee'] },
        'TABLE',
        () => false,
      ),
    ).toThrow("You don't have permission to report on Leave.");
  });
});

describe('report catalog loaders', () => {
  it.each(REPORT_DATASETS.map((dataset) => dataset.key))(
    '%s only reads the asking tenant',
    async (key) => {
      const { prisma, queries } = recordingPrisma();

      await getReportDataset(key)?.load(prisma, 'tenant-a', {});

      expect(queries.length).toBeGreaterThan(0);
      for (const query of queries) {
        expect(query.where.tenantId).toBe('tenant-a');
      }
    },
  );

  it('reads only approved time', async () => {
    const { prisma, queries } = recordingPrisma();

    await getReportDataset('timeEntries')?.load(prisma, 'tenant-a', {});

    expect(queries[0].where.submission).toEqual({
      is: { submission: { status: 'APPROVED' } },
    });
  });

  it('reads only the current year of leave balances when no dates are chosen', async () => {
    const { prisma, queries } = recordingPrisma();

    await getReportDataset('leaveBalances')?.load(prisma, 'tenant-a', {});

    expect(queries[0].where.year).toBe(new Date().getUTCFullYear());
  });
});

describe('narrowing to employees', () => {
  const everything = () => true;
  const leave = getReportDataset('leave')!;
  const person = (
    employeeId: string,
    employee: string,
    department: string,
  ) => ({
    employeeId,
    employee,
    department,
  });
  // Two different people who share a name.
  const rows = [
    person('1', 'Ama Mensah', 'Finance'),
    person('1', 'Ama Mensah', 'Finance'),
    person('2', 'Ama Mensah', 'Sales'),
  ];
  const block = {
    dataset: 'leave',
    columns: ['employee', 'department'],
    filters: [{ field: EMPLOYEE_FILTER, values: ['2'] }],
  };

  it('keeps only the picked employee, whoever else shares the name', () => {
    validateBlock(block, 'TABLE', everything);
    const result = runBlock(leave, rows, block, { truncated: false });

    expect(result.rows).toEqual([
      { employee: 'Ama Mensah', department: 'Sales' },
    ]);
  });

  it('lists each employee once with something to tell them apart', () => {
    expect(listEmployees(leave, rows)).toEqual([
      { id: '1', name: 'Ama Mensah', detail: 'Finance' },
      { id: '2', name: 'Ama Mensah', detail: 'Sales' },
    ]);
  });

  it('refuses data that does not belong to employees', () => {
    expect(() =>
      validateBlock(
        { ...block, dataset: 'applications', columns: ['applicant'] },
        'TABLE',
        everything,
      ),
    ).toThrow("Job applications can't be narrowed to employees.");
  });

  it('refuses to list employees of data the user cannot see', () => {
    expect(() => employeeDataset('payroll', () => false)).toThrow(
      "You don't have permission to report on Payroll.",
    );
  });

  it('gives loaded rows the employee id without offering it as a field', async () => {
    const prisma = {
      leaveRequest: {
        findMany: () =>
          Promise.resolve([
            {
              status: 'APPROVED',
              totalDays: 2,
              leaveType: { name: 'Annual' },
              employee: { id: 'e1', firstName: 'Ama', lastName: 'Mensah' },
            },
          ]),
      },
    } as unknown as PrismaService;

    const [row] = await leave.load(prisma, 'tenant-a', {});

    expect(row.employeeId).toBe('e1');
    expect(leave.fields.map((f) => f.key)).not.toContain('employeeId');
  });
});
