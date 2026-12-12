import { ReportRow, getReportDataset } from './report-catalog';
import {
  EMPLOYEE_FILTER,
  MAX_PIVOT_COLUMNS,
  PivotResult,
  ReportBlock,
  ReportPivot,
  runBlock,
  validateBlock,
} from './report-engine';

const leave = getReportDataset('leave')!;
const everything = () => true;

const record = (
  employeeId: string,
  employee: string,
  department: string,
  leaveType: string,
  totalDays: number,
  startDate = new Date('2026-01-10'),
): ReportRow => ({
  employeeId,
  employee,
  department,
  leaveType,
  totalDays,
  startDate,
});

const rows = [
  record('1', 'Ama Mensah', 'Finance', 'Annual', 2),
  record('1', 'Ama Mensah', 'Finance', 'Annual', 4),
  record('1', 'Ama Mensah', 'Finance', 'Sick', 9),
  record('2', 'Ama Mensah', 'Sales', 'Annual', 1),
];

const block = (pivot: ReportPivot): ReportBlock => ({
  dataset: 'leave',
  pivot,
});

const run = (pivot: ReportPivot, data = rows) => {
  validateBlock(block(pivot), 'TABLE', everything);
  return runBlock(leave, data, block(pivot), {
    truncated: false,
  }) as PivotResult;
};

const sumOfDays = { field: 'totalDays', aggregation: 'sum' } as const;

describe('pivot tables', () => {
  it('totals each row, each column and everything', () => {
    const result = run({
      rows: { field: 'department' },
      columns: { field: 'leaveType' },
      value: sumOfDays,
    });

    expect(result.columns).toEqual(['Annual', 'Sick']);
    expect(result.rows).toEqual([
      { label: 'Finance', values: [6, 9], total: 15 },
      // No sick leave at all is "no data", not zero.
      { label: 'Sales', values: [1, null], total: 1 },
    ]);
    expect(result.totals).toEqual([7, 9]);
    expect(result.total).toBe(16);
  });

  it('averages the records for a total, not the averages', () => {
    const result = run({
      rows: { field: 'department' },
      value: { field: 'totalDays', aggregation: 'avg' },
    });

    expect(result.columns).toEqual([]);
    expect(result.rows.map((row) => row.total)).toEqual([5, 1]);
    expect(result.total).toBe(4);
  });

  it('keeps two employees with one name apart', () => {
    const result = run({
      rows: { field: EMPLOYEE_FILTER },
      value: sumOfDays,
    });

    expect(result.rows.map((row) => [row.label, row.total])).toEqual([
      ['Ama Mensah (Finance)', 15],
      ['Ama Mensah (Sales)', 1],
    ]);
  });

  it('keeps the latest dates when there are too many columns', () => {
    const many = Array.from({ length: MAX_PIVOT_COLUMNS + 2 }, (_, i) =>
      record('1', 'Ama', 'Finance', 'Annual', 1, new Date(Date.UTC(2020, i))),
    );

    const result = run(
      {
        rows: { field: 'department' },
        columns: { field: 'startDate', granularity: 'month' },
        value: sumOfDays,
      },
      many,
    );

    expect(result.columns).toHaveLength(MAX_PIVOT_COLUMNS);
    expect(result.columns[0]).toBe('2020-03');
    expect(result.cut).toEqual({ rows: false, columns: true });
    // The total still covers the months that don't fit.
    expect(result.total).toBe(MAX_PIVOT_COLUMNS + 2);
  });

  it.each([
    [
      'the same field twice',
      {
        rows: { field: 'department' },
        columns: { field: 'department' },
        value: sumOfDays,
      },
      'different things',
    ],
    [
      'a date with no granularity',
      { rows: { field: 'startDate' }, value: sumOfDays },
      'Pick how to group',
    ],
    [
      'a text field down the side',
      { rows: { field: 'employee' }, value: sumOfDays },
      "can't be used as the rows",
    ],
    [
      'a value that is not a number',
      {
        rows: { field: 'department' },
        value: { field: 'status', aggregation: 'sum' as const },
      },
      "can't be measured that way",
    ],
    [
      'adding up a number as if it were a count of different ones',
      {
        rows: { field: 'department' },
        value: { field: 'totalDays', aggregation: 'distinct' as const },
      },
      "can't be measured that way",
    ],
  ])('refuses %s', (_, pivot, message) => {
    expect(() => validateBlock(block(pivot), 'TABLE', everything)).toThrow(
      message,
    );
  });

  it('refuses data and fields the user cannot see', () => {
    expect(() =>
      validateBlock(
        block({ rows: { field: 'department' }, value: sumOfDays }),
        'TABLE',
        () => false,
      ),
    ).toThrow("You don't have permission to report on Leave.");
    expect(() =>
      validateBlock(
        {
          dataset: 'employees',
          pivot: {
            rows: { field: 'department' },
            value: { field: 'basicSalary', aggregation: 'sum' },
          },
        },
        'TABLE',
        () => false,
      ),
    ).toThrow('Basic salary');
  });
});
