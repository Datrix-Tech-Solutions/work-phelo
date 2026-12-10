import { PrismaService } from '../prisma/prisma.service';

/**
 * The report builder never touches the database with anything the user typed. A report only
 * names a dataset and fields from this catalog; the loaders below decide what is read, and the
 * engine (report-engine.ts) groups and totals the result in memory.
 */

/** What a field can be used for. `text` is a column only: it can't be grouped, filtered or summed. */
export type ReportFieldKind = 'category' | 'date' | 'number' | 'text';

export type ReportValue = string | number | boolean | Date | null;
export type ReportRow = Record<string, ReportValue>;

export interface ReportField {
  key: string;
  label: string;
  kind: ReportFieldKind;
  /** Permission rule (for example `payroll:VIEW`) the user needs on top of the reports page. */
  requires?: string;
}

export interface ReportPeriod {
  from?: Date;
  to?: Date;
}

export interface ReportDataset {
  key: string;
  label: string;
  description: string;
  /** Permission rules for this data's own area. Holding any one of them is enough. */
  requires?: string[];
  fields: ReportField[];
  /** The date field the report period applies to. Always one of `fields`. */
  dateField: string;
  /**
   * The field naming the employee a record belongs to, when it belongs to one. Such datasets
   * also give each row an `employeeId` to filter on; it is not a field, so it's never shown.
   */
  employeeField?: string;
  load: (
    prisma: PrismaService,
    tenantId: string,
    period: ReportPeriod,
  ) => Promise<ReportRow[]>;
}

/** Most rows one report block reads. Past this the block says it was cut short. */
export const REPORT_ROW_CAP = 50_000;

const NOT_SET = 'Not set';
const UNASSIGNED = 'Unassigned';

const label = (value: string | null | undefined, fallback = NOT_SET) =>
  value && value.length > 0 ? value : fallback;

/** `FULL_TIME` -> `Full time`. */
export const humanizeEnum = (value: string | null | undefined) => {
  if (!value) return NOT_SET;
  const spaced = value.toLowerCase().replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const fullName = (e: { firstName: string; lastName: string }) =>
  `${e.firstName} ${e.lastName}`.trim();

const dateRange = (period: ReportPeriod) =>
  period.from || period.to
    ? {
        ...(period.from ? { gte: period.from } : {}),
        ...(period.to ? { lte: period.to } : {}),
      }
    : undefined;

const startOfMonth = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

const employeesDataset: ReportDataset = {
  key: 'employees',
  employeeField: 'name',
  label: 'Employees',
  description:
    'Headcount and workforce make-up by department, branch, status and more.',
  dateField: 'hireDate',
  fields: [
    { key: 'name', label: 'Employee', kind: 'text' },
    { key: 'employeeNumber', label: 'Employee number', kind: 'text' },
    { key: 'jobTitle', label: 'Job title', kind: 'category' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'branch', label: 'Branch', kind: 'category' },
    { key: 'gender', label: 'Gender', kind: 'category' },
    { key: 'employmentType', label: 'Employment type', kind: 'category' },
    { key: 'employmentStatus', label: 'Employment status', kind: 'category' },
    { key: 'maritalStatus', label: 'Marital status', kind: 'category' },
    { key: 'hireDate', label: 'Hire date', kind: 'date' },
    {
      key: 'basicSalary',
      label: 'Basic salary',
      kind: 'number',
      requires: 'payroll:VIEW',
    },
  ],
  async load(prisma, tenantId, period) {
    const hireDate = dateRange(period);
    const employees = await prisma.employee.findMany({
      where: { tenantId, ...(hireDate ? { hireDate } : {}) },
      take: REPORT_ROW_CAP,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeNumber: true,
        jobTitle: true,
        gender: true,
        employmentType: true,
        employmentStatus: true,
        maritalStatus: true,
        hireDate: true,
        basicSalary: true,
        department: { select: { name: true } },
        branch: { select: { name: true } },
      },
    });

    return employees.map((e) => ({
      employeeId: e.id,
      name: fullName(e),
      employeeNumber: e.employeeNumber,
      jobTitle: label(e.jobTitle),
      department: label(e.department?.name, UNASSIGNED),
      branch: label(e.branch?.name, UNASSIGNED),
      gender: humanizeEnum(e.gender),
      employmentType: humanizeEnum(e.employmentType),
      employmentStatus: humanizeEnum(e.employmentStatus),
      maritalStatus: humanizeEnum(e.maritalStatus),
      hireDate: e.hireDate,
      basicSalary: Number(e.basicSalary),
    }));
  },
};

const leaveDataset: ReportDataset = {
  key: 'leave',
  employeeField: 'employee',
  label: 'Leave',
  description: 'Leave requests and days taken by type, department and status.',
  requires: ['leave:VIEW', 'leave:APPROVE'],
  dateField: 'startDate',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'leaveType', label: 'Leave type', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'startDate', label: 'Start date', kind: 'date' },
    { key: 'endDate', label: 'End date', kind: 'date' },
    { key: 'requestedOn', label: 'Requested on', kind: 'date' },
    { key: 'totalDays', label: 'Days', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const startDate = dateRange(period);
    const requests = await prisma.leaveRequest.findMany({
      where: { tenantId, ...(startDate ? { startDate } : {}) },
      take: REPORT_ROW_CAP,
      select: {
        startDate: true,
        endDate: true,
        createdAt: true,
        totalDays: true,
        status: true,
        leaveType: { select: { name: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return requests.map((r) => ({
      employeeId: r.employee.id,
      employee: fullName(r.employee),
      department: label(r.employee.department?.name, UNASSIGNED),
      leaveType: r.leaveType.name,
      status: humanizeEnum(r.status),
      startDate: r.startDate,
      endDate: r.endDate,
      requestedOn: r.createdAt,
      totalDays: r.totalDays,
    }));
  },
};

const attendanceDataset: ReportDataset = {
  key: 'attendance',
  employeeField: 'employee',
  label: 'Attendance',
  description:
    'Clock-ins, hours worked and lateness by employee, department and work mode.',
  requires: ['attendance:VIEW'],
  dateField: 'date',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'workMode', label: 'Work mode', kind: 'category' },
    { key: 'punctuality', label: 'Punctuality', kind: 'category' },
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'hoursWorked', label: 'Hours worked', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const date = dateRange(period);
    const records = await prisma.clockRecord.findMany({
      where: { tenantId, ...(date ? { date } : {}) },
      take: REPORT_ROW_CAP,
      select: {
        date: true,
        hoursWorked: true,
        isLate: true,
        workMode: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return records.map((r) => ({
      employeeId: r.employee.id,
      employee: fullName(r.employee),
      department: label(r.employee.department?.name, UNASSIGNED),
      workMode: humanizeEnum(r.workMode),
      punctuality: r.isLate ? 'Late' : 'On time',
      date: r.date,
      // An open clock record has no hours yet; leaving it null keeps it out of sums and averages.
      hoursWorked: r.hoursWorked === null ? null : Number(r.hoursWorked),
    }));
  },
};

/** A run's month and year are stored as two integers, so the period is applied after the
 * read. Runs are few (one per month per payslip type), so this stays small. */
const payrollRunsIn = async (
  prisma: PrismaService,
  tenantId: string,
  period: ReportPeriod,
) => {
  const runs = await prisma.payrollRun.findMany({
    where: { tenantId },
    select: { id: true, month: true, year: true, status: true },
  });
  return runs
    .map((run) => ({
      ...run,
      payPeriod: new Date(Date.UTC(run.year, run.month - 1, 1)),
    }))
    .filter(
      (run) =>
        (!period.from || run.payPeriod >= startOfMonth(period.from)) &&
        (!period.to || run.payPeriod <= period.to),
    );
};

const payrollDataset: ReportDataset = {
  key: 'payroll',
  employeeField: 'employee',
  label: 'Payroll',
  description: 'Payslip figures by department, month and run status.',
  requires: ['payroll:VIEW'],
  dateField: 'payPeriod',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'runStatus', label: 'Run status', kind: 'category' },
    { key: 'payPeriod', label: 'Pay period', kind: 'date' },
    { key: 'basicSalary', label: 'Basic salary', kind: 'number' },
    { key: 'totalAllowances', label: 'Allowances', kind: 'number' },
    { key: 'grossSalary', label: 'Gross pay', kind: 'number' },
    { key: 'incomeTax', label: 'Income tax', kind: 'number' },
    { key: 'totalDeductions', label: 'Total deductions', kind: 'number' },
    { key: 'netSalary', label: 'Net pay', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const inPeriod = await payrollRunsIn(prisma, tenantId, period);
    if (inPeriod.length === 0) return [];
    const runById = new Map(inPeriod.map((run) => [run.id, run]));

    const items = await prisma.payrollItem.findMany({
      where: { tenantId, payrollRunId: { in: [...runById.keys()] } },
      take: REPORT_ROW_CAP,
      select: {
        payrollRunId: true,
        basicSalary: true,
        totalAllowances: true,
        grossSalary: true,
        incomeTax: true,
        payeTax: true,
        totalDeductions: true,
        netSalary: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return items.flatMap((item) => {
      const run = runById.get(item.payrollRunId);
      if (!run) return [];
      // Runs made before payroll configurations keep their tax in `payeTax`.
      const incomeTax = Number(item.incomeTax) || Number(item.payeTax);
      return [
        {
          employeeId: item.employee.id,
          employee: fullName(item.employee),
          department: label(item.employee.department?.name, UNASSIGNED),
          runStatus: humanizeEnum(run.status),
          payPeriod: run.payPeriod,
          basicSalary: Number(item.basicSalary),
          totalAllowances: Number(item.totalAllowances),
          grossSalary: Number(item.grossSalary),
          incomeTax,
          totalDeductions: Number(item.totalDeductions),
          netSalary: Number(item.netSalary),
        },
      ];
    });
  },
};

const leaveBalancesDataset: ReportDataset = {
  key: 'leaveBalances',
  employeeField: 'employee',
  label: 'Leave balances',
  description:
    "Leave days allowed, used and remaining. This year's, unless dates are chosen.",
  requires: ['leave:VIEW', 'leave:APPROVE'],
  dateField: 'leaveYear',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'leaveType', label: 'Leave type', kind: 'category' },
    { key: 'leaveYear', label: 'Leave year', kind: 'date' },
    { key: 'totalDays', label: 'Days allowed', kind: 'number' },
    { key: 'usedDays', label: 'Days used', kind: 'number' },
    { key: 'pendingDays', label: 'Days pending', kind: 'number' },
    { key: 'remainingDays', label: 'Days remaining', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    // Balances are per year, so adding several years together would count days twice over.
    // With no dates chosen, only the current year is read.
    const year =
      period.from || period.to
        ? {
            ...(period.from ? { gte: period.from.getUTCFullYear() } : {}),
            ...(period.to ? { lte: period.to.getUTCFullYear() } : {}),
          }
        : new Date().getUTCFullYear();
    const balances = await prisma.leaveBalance.findMany({
      where: { tenantId, year },
      take: REPORT_ROW_CAP,
      select: {
        year: true,
        totalDays: true,
        usedDays: true,
        pendingDays: true,
        remainingDays: true,
        leaveType: { select: { name: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return balances.map((b) => ({
      employeeId: b.employee.id,
      employee: fullName(b.employee),
      department: label(b.employee.department?.name, UNASSIGNED),
      leaveType: b.leaveType.name,
      leaveYear: new Date(Date.UTC(b.year, 0, 1)),
      totalDays: b.totalDays,
      usedDays: b.usedDays,
      pendingDays: b.pendingDays,
      remainingDays: b.remainingDays,
    }));
  },
};

// Contact details and expected salary are deliberately not read.
const applicationsDataset: ReportDataset = {
  key: 'applications',
  label: 'Job applications',
  description: 'Submitted applications by vacancy, stage and outcome.',
  requires: ['recruitment.candidates:VIEW'],
  dateField: 'appliedOn',
  fields: [
    { key: 'applicant', label: 'Applicant', kind: 'text' },
    { key: 'vacancy', label: 'Vacancy', kind: 'category' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'stage', label: 'Stage', kind: 'category' },
    { key: 'outcome', label: 'Outcome', kind: 'category' },
    { key: 'educationLevel', label: 'Education level', kind: 'category' },
    { key: 'appliedOn', label: 'Applied on', kind: 'date' },
    { key: 'yearsOfExperience', label: 'Years of experience', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const appliedAt = dateRange(period);
    const applications = await prisma.recruitmentApplication.findMany({
      where: {
        tenantId,
        status: 'SUBMITTED',
        ...(appliedAt ? { appliedAt } : {}),
      },
      take: REPORT_ROW_CAP,
      select: {
        firstName: true,
        lastName: true,
        appliedAt: true,
        yearsOfExperience: true,
        highestEducationLevel: true,
        onboardedAt: true,
        autoRejectedAt: true,
        currentStage: { select: { name: true } },
        vacancy: {
          select: { title: true, department: { select: { name: true } } },
        },
      },
    });

    return applications.map((a) => ({
      applicant: label(`${a.firstName ?? ''} ${a.lastName ?? ''}`.trim()),
      vacancy: label(a.vacancy.title),
      department: label(a.vacancy.department?.name, UNASSIGNED),
      stage: label(a.currentStage?.name),
      outcome: a.onboardedAt
        ? 'Hired'
        : a.autoRejectedAt
          ? 'Auto-rejected'
          : 'In progress',
      educationLevel: label(a.highestEducationLevel),
      appliedOn: a.appliedAt,
      yearsOfExperience: a.yearsOfExperience,
    }));
  },
};

const exitEmployee = {
  id: true,
  firstName: true,
  lastName: true,
  jobTitle: true,
  hireDate: true,
  department: { select: { name: true } },
  branch: { select: { name: true } },
} as const;

const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

const exitRow = (
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    jobTitle: string | null;
    hireDate: Date | null;
    department: { name: string } | null;
    branch: { name: string } | null;
  },
  lastWorkingDate: Date,
) => ({
  employeeId: employee.id,
  employee: fullName(employee),
  jobTitle: label(employee.jobTitle),
  department: label(employee.department?.name, UNASSIGNED),
  branch: label(employee.branch?.name, UNASSIGNED),
  lastWorkingDate,
  yearsOfService: employee.hireDate
    ? Math.max(
        0,
        Math.round(
          ((lastWorkingDate.getTime() - employee.hireDate.getTime()) /
            MS_PER_YEAR) *
            10,
        ) / 10,
      )
    : null,
});

const exitsDataset: ReportDataset = {
  key: 'exits',
  employeeField: 'employee',
  label: 'Exits',
  description:
    'Leavers and pending resignations by reason, department and length of service.',
  requires: ['offboarding:EDIT'],
  dateField: 'lastWorkingDate',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'jobTitle', label: 'Job title', kind: 'category' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'branch', label: 'Branch', kind: 'category' },
    { key: 'exitType', label: 'Exit type', kind: 'category' },
    { key: 'progress', label: 'Progress', kind: 'category' },
    { key: 'resignationReason', label: 'Resignation reason', kind: 'category' },
    { key: 'lastWorkingDate', label: 'Last working date', kind: 'date' },
    { key: 'yearsOfService', label: 'Years of service', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const lastWorkingDate = dateRange(period);
    const where = {
      tenantId,
      ...(lastWorkingDate ? { lastWorkingDate } : {}),
    };
    const [offboardings, resignations] = await Promise.all([
      prisma.offboardingRecord.findMany({
        where,
        take: REPORT_ROW_CAP,
        select: {
          reason: true,
          isDraft: true,
          lastWorkingDate: true,
          employee: {
            select: {
              ...exitEmployee,
              resignation: { select: { reason: true } },
            },
          },
        },
      }),
      // Only those still waiting: once offboarding starts, the record above covers them.
      prisma.resignationRecord.findMany({
        where: { ...where, status: 'PENDING' },
        take: REPORT_ROW_CAP,
        select: {
          reason: true,
          lastWorkingDate: true,
          employee: { select: exitEmployee },
        },
      }),
    ]);

    return [
      ...offboardings.map((o) => ({
        ...exitRow(o.employee, o.lastWorkingDate),
        exitType: humanizeEnum(o.reason),
        progress: o.isDraft ? 'Offboarding' : 'Completed',
        resignationReason: humanizeEnum(o.employee.resignation?.reason),
      })),
      ...resignations.map((r) => ({
        ...exitRow(r.employee, r.lastWorkingDate),
        exitType: 'Resignation',
        progress: 'Awaiting offboarding',
        resignationReason: humanizeEnum(r.reason),
      })),
    ].slice(0, REPORT_ROW_CAP);
  },
};

const appraisalsDataset: ReportDataset = {
  key: 'appraisals',
  employeeField: 'employee',
  label: 'Appraisals',
  description: 'Appraisal scores and progress by cycle and department.',
  requires: ['appraisals:VIEW', 'appraisals:CREATE', 'appraisal-settings:EDIT'],
  dateField: 'cycleStart',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'cycle', label: 'Cycle', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'cycleStart', label: 'Cycle start', kind: 'date' },
    { key: 'selfScore', label: 'Self score', kind: 'number' },
    { key: 'managerScore', label: 'Manager score', kind: 'number' },
    { key: 'finalScore', label: 'Final score', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const startDate = dateRange(period);
    const appraisals = await prisma.appraisal.findMany({
      where: { tenantId, ...(startDate ? { cycle: { startDate } } : {}) },
      take: REPORT_ROW_CAP,
      select: {
        status: true,
        selfScore: true,
        managerScore: true,
        finalScore: true,
        cycle: { select: { title: true, startDate: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return appraisals.map((a) => ({
      employeeId: a.employee.id,
      employee: fullName(a.employee),
      department: label(a.employee.department?.name, UNASSIGNED),
      cycle: a.cycle.title,
      status: humanizeEnum(a.status),
      cycleStart: a.cycle.startDate,
      selfScore: a.selfScore,
      managerScore: a.managerScore,
      finalScore: a.finalScore,
    }));
  },
};

const assetsDataset: ReportDataset = {
  key: 'assets',
  employeeField: 'holder',
  label: 'Assets',
  description: 'Company assets by type, status, condition and holder.',
  requires: ['assets:VIEW', 'assets:CREATE', 'assets:EDIT', 'assets:ASSIGN'],
  dateField: 'purchaseDate',
  fields: [
    { key: 'name', label: 'Asset', kind: 'text' },
    { key: 'assetNumber', label: 'Asset number', kind: 'text' },
    { key: 'type', label: 'Type', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'condition', label: 'Condition', kind: 'category' },
    { key: 'branch', label: 'Branch', kind: 'category' },
    { key: 'holder', label: 'Assigned to', kind: 'category' },
    { key: 'department', label: "Holder's department", kind: 'category' },
    { key: 'currency', label: 'Currency', kind: 'category' },
    { key: 'purchaseDate', label: 'Purchase date', kind: 'date' },
    { key: 'purchaseCost', label: 'Purchase cost', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const purchaseDate = dateRange(period);
    const assets = await prisma.asset.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(purchaseDate ? { purchaseDate } : {}),
      },
      take: REPORT_ROW_CAP,
      select: {
        name: true,
        assetNumber: true,
        type: true,
        customType: true,
        status: true,
        condition: true,
        currency: true,
        purchaseDate: true,
        purchaseCost: true,
        branch: { select: { name: true } },
        assignedEmployee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return assets.map((a) => ({
      name: a.name,
      assetNumber: a.assetNumber,
      type:
        a.type === 'OTHER' && a.customType
          ? a.customType
          : humanizeEnum(a.type),
      status: humanizeEnum(a.status),
      condition: humanizeEnum(a.condition),
      branch: label(a.branch?.name, UNASSIGNED),
      employeeId: a.assignedEmployee?.id ?? null,
      holder: a.assignedEmployee ? fullName(a.assignedEmployee) : UNASSIGNED,
      department: label(a.assignedEmployee?.department?.name, UNASSIGNED),
      currency: label(a.currency),
      purchaseDate: a.purchaseDate,
      purchaseCost: a.purchaseCost === null ? null : Number(a.purchaseCost),
    }));
  },
};

const payrollLinesDataset: ReportDataset = {
  key: 'payrollLines',
  employeeField: 'employee',
  label: 'Payroll breakdown',
  description:
    'Each allowance, deduction and contribution on payslips, by name.',
  requires: ['payroll:VIEW'],
  dateField: 'payPeriod',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'component', label: 'Component', kind: 'category' },
    { key: 'componentType', label: 'Component type', kind: 'category' },
    { key: 'runStatus', label: 'Run status', kind: 'category' },
    { key: 'payPeriod', label: 'Pay period', kind: 'date' },
    { key: 'amount', label: 'Amount', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const inPeriod = await payrollRunsIn(prisma, tenantId, period);
    if (inPeriod.length === 0) return [];
    const runById = new Map(inPeriod.map((run) => [run.id, run]));

    const lines = await prisma.payrollItemLine.findMany({
      where: {
        tenantId,
        payrollItem: { payrollRunId: { in: [...runById.keys()] } },
      },
      take: REPORT_ROW_CAP,
      select: {
        name: true,
        kind: true,
        amount: true,
        payrollItem: {
          select: {
            payrollRunId: true,
            employee: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                department: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    return lines.flatMap((line) => {
      const run = runById.get(line.payrollItem.payrollRunId);
      if (!run) return [];
      const { employee } = line.payrollItem;
      return [
        {
          employeeId: employee.id,
          employee: fullName(employee),
          department: label(employee.department?.name, UNASSIGNED),
          component: line.name,
          componentType: humanizeEnum(line.kind),
          runStatus: humanizeEnum(run.status),
          payPeriod: run.payPeriod,
          amount: Number(line.amount),
        },
      ];
    });
  },
};

// No cost or billing figures: those follow stricter rules in the time sheet's own reports.
const timeEntriesDataset: ReportDataset = {
  key: 'timeEntries',
  employeeField: 'employee',
  label: 'Time sheet',
  description: 'Approved hours by programme, client, activity and employee.',
  requires: ['timesheet.entries:VIEW', 'timesheet.finances:VIEW'],
  dateField: 'date',
  fields: [
    { key: 'employee', label: 'Employee', kind: 'text' },
    { key: 'department', label: 'Department', kind: 'category' },
    { key: 'programme', label: 'Programme', kind: 'category' },
    { key: 'client', label: 'Client', kind: 'category' },
    { key: 'activity', label: 'Activity', kind: 'category' },
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'hours', label: 'Hours', kind: 'number' },
  ],
  async load(prisma, tenantId, period) {
    const date = dateRange(period);
    const logs = await prisma.timeLog.findMany({
      where: {
        tenantId,
        ...(date ? { date } : {}),
        submission: { is: { submission: { status: 'APPROVED' } } },
      },
      take: REPORT_ROW_CAP,
      orderBy: { date: 'desc' },
      select: {
        date: true,
        startMinute: true,
        endMinute: true,
        programme: { select: { name: true, clientName: true } },
        activity: { select: { name: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    return logs.map((log) => ({
      employeeId: log.employee.id,
      employee: fullName(log.employee),
      department: label(log.employee.department?.name, UNASSIGNED),
      programme: log.programme.name,
      client: label(log.programme.clientName),
      activity: log.activity.name,
      date: log.date,
      // Kept to four places so that many short entries still add up to the right total.
      hours:
        Math.round(((log.endMinute - log.startMinute) / 60) * 10_000) / 10_000,
    }));
  },
};

const projectTasksDataset: ReportDataset = {
  key: 'projectTasks',
  employeeField: 'assignee',
  label: 'Project tasks',
  description:
    'Tasks by project, status, priority and who they are assigned to.',
  // The same rules that show someone every project on the projects pages.
  requires: [
    'projects:VIEW',
    'projects:CREATE',
    'projects:EDIT',
    'projects:DELETE',
    'projects:ASSIGN',
    'project-tasks:VIEW',
    'project-tasks:CREATE',
    'project-tasks:EDIT',
    'project-tasks:DELETE',
    'project-tasks:ASSIGN',
  ],
  dateField: 'createdOn',
  fields: [
    { key: 'task', label: 'Task', kind: 'text' },
    { key: 'project', label: 'Project', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'priority', label: 'Priority', kind: 'category' },
    { key: 'assignee', label: 'Assigned to', kind: 'category' },
    { key: 'timeliness', label: 'Timeliness', kind: 'category' },
    { key: 'createdOn', label: 'Created on', kind: 'date' },
    { key: 'dueDate', label: 'Due date', kind: 'date' },
    { key: 'completedOn', label: 'Completed on', kind: 'date' },
  ],
  async load(prisma, tenantId, period) {
    const createdAt = dateRange(period);
    const tasks = await prisma.projectTask.findMany({
      where: {
        tenantId,
        project: { isArchived: false },
        ...(createdAt ? { createdAt } : {}),
      },
      take: REPORT_ROW_CAP,
      select: {
        name: true,
        status: true,
        priority: true,
        priorityName: true,
        createdAt: true,
        dueDate: true,
        completedAt: true,
        project: { select: { name: true } },
        assignedEmployee: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    return tasks.map((t) => {
      const done = t.completedAt !== null || t.status === 'DONE';
      return {
        task: t.name,
        project: t.project.name,
        status: humanizeEnum(t.status),
        priority: t.priorityName || humanizeEnum(t.priority),
        employeeId: t.assignedEmployee?.id ?? null,
        assignee: t.assignedEmployee
          ? fullName(t.assignedEmployee)
          : UNASSIGNED,
        timeliness: done
          ? 'Done'
          : !t.dueDate
            ? 'No due date'
            : t.dueDate < today
              ? 'Overdue'
              : 'Not yet due',
        createdOn: t.createdAt,
        dueDate: t.dueDate,
        completedOn: t.completedAt,
      };
    });
  },
};

export const REPORT_DATASETS: readonly ReportDataset[] = [
  employeesDataset,
  leaveDataset,
  attendanceDataset,
  payrollDataset,
  leaveBalancesDataset,
  applicationsDataset,
  appraisalsDataset,
  exitsDataset,
  assetsDataset,
  payrollLinesDataset,
  timeEntriesDataset,
  projectTasksDataset,
];

export const getReportDataset = (key: string) =>
  REPORT_DATASETS.find((dataset) => dataset.key === key);
