import { BadRequestException } from '@nestjs/common';
import { ReportRow, getReportDataset } from './report-catalog';
import {
  ChartResult,
  EMPLOYEE_FILTER,
  FILTER_OPS,
  ReportBlock,
  describeCatalog,
  operatorsFor,
  runBlock,
  validateBlock,
} from './report-engine';
import { REPORT_DATASETS } from './report-catalog';

const leave = getReportDataset('leave')!;
const everything = () => true;

const record = (
  id: string,
  employee: string,
  department: string,
  leaveType: string,
  totalDays: number | null,
  startDate: Date | null,
): ReportRow => ({
  employeeId: id,
  employee,
  department,
  leaveType,
  status: 'Approved',
  totalDays,
  startDate,
});

const rows = [
  record('1', 'Ama Mensah', 'Finance', 'Annual', 2, new Date('2026-01-10')),
  record('2', 'Kofi Boateng', 'Sales', 'Annual', 10, new Date('2026-03-01')),
  record(
    '3',
    'Esi Owusu',
    'Sales',
    'Sick',
    5,
    new Date('2026-03-15T23:30:00Z'),
  ),
  record('4', 'Yaw Asante', 'Finance', 'Sick', null, null),
];

const filtered = (filters: NonNullable<ReportBlock['filters']>) => {
  const block: ReportBlock = {
    dataset: 'leave',
    chartType: 'BAR',
    groupBy: { field: 'department' },
    measures: [{ field: '__count', aggregation: 'count' }],
    filters,
  };
  validateBlock(block, 'CHART', everything);
  const result = runBlock(leave, rows, block, {
    truncated: false,
  }) as ChartResult;
  return Object.fromEntries(result.rows.map((r) => [r.group, r.values[0]]));
};

const rejected = (filters: NonNullable<ReportBlock['filters']>) =>
  expect(() =>
    validateBlock(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: '__count', aggregation: 'count' }],
        filters,
      },
      'CHART',
      everything,
    ),
  ).toThrow(BadRequestException);

describe('filter operators', () => {
  it('keeps "is any of" as what a filter without an operator means', () => {
    expect(filtered([{ field: 'department', values: ['Sales'] }])).toEqual({
      Sales: 2,
    });
    expect(
      filtered([{ field: 'department', op: 'in', values: ['Sales'] }]),
    ).toEqual({
      Sales: 2,
    });
  });

  it('leaves out what "is none of" names', () => {
    expect(
      filtered([{ field: 'department', op: 'notIn', values: ['Sales'] }]),
    ).toEqual({
      Finance: 2,
    });
  });

  it('compares numbers, and treats a record with no number as never in range', () => {
    const days = (
      op: 'eq' | 'neq' | 'gt' | 'lt' | 'between',
      values: string[],
    ) => filtered([{ field: 'totalDays', op, values }]);
    expect(days('eq', ['5'])).toEqual({ Sales: 1 });
    // The record with no number is not equal to 5, so it stays.
    expect(days('neq', ['5'])).toEqual({ Finance: 2, Sales: 1 });
    expect(days('gt', ['2'])).toEqual({ Sales: 2 });
    expect(days('lt', ['10'])).toEqual({ Finance: 1, Sales: 1 });
    expect(days('between', ['2', '5'])).toEqual({ Finance: 1, Sales: 1 });
  });

  it('compares dates by the day, never the time, and leaves out records with none', () => {
    const start = (op: 'gt' | 'lt' | 'between', values: string[]) =>
      filtered([{ field: 'startDate', op, values }]);
    expect(start('between', ['2026-03-01', '2026-03-15'])).toEqual({
      Sales: 2,
    });
    // 23:30 UTC on the 15th is still the 15th.
    expect(start('gt', ['2026-03-14'])).toEqual({ Sales: 1 });
    expect(start('lt', ['2026-03-01'])).toEqual({ Finance: 1 });
  });

  it('matches text without regard to case', () => {
    expect(
      filtered([{ field: 'employee', op: 'contains', values: ['MENSAH'] }]),
    ).toEqual({
      Finance: 1,
    });
    expect(
      filtered([{ field: 'employee', op: 'eq', values: ['esi owusu'] }]),
    ).toEqual({
      Sales: 1,
    });
    expect(
      filtered([{ field: 'employee', op: 'neq', values: ['esi owusu'] }]),
    ).toEqual({
      Finance: 2,
      Sales: 1,
    });
  });

  it('combines filters with AND, and values within one with OR', () => {
    expect(
      filtered([
        { field: 'department', values: ['Sales', 'Finance'] },
        { field: 'leaveType', values: ['Sick'] },
        { field: 'totalDays', op: 'gt', values: ['1'] },
      ]),
    ).toEqual({ Sales: 1 });
  });

  it('ignores a filter that has no values yet', () => {
    expect(
      filtered([{ field: 'department', op: 'notIn', values: [] }]),
    ).toEqual({
      Finance: 2,
      Sales: 2,
    });
  });

  it('narrows to people by id, and lets people be left out', () => {
    expect(filtered([{ field: EMPLOYEE_FILTER, values: ['1', '3'] }])).toEqual({
      Finance: 1,
      Sales: 1,
    });
    expect(
      filtered([{ field: EMPLOYEE_FILTER, op: 'notIn', values: ['1', '3'] }]),
    ).toEqual({
      Finance: 1,
      Sales: 1,
    });
  });

  describe('refuses', () => {
    it('an operator that does not fit the field', () => {
      rejected([{ field: 'department', op: 'gt', values: ['1'] }]);
      rejected([{ field: 'totalDays', op: 'contains', values: ['1'] }]);
      rejected([{ field: 'startDate', op: 'eq', values: ['2026-01-01'] }]);
      rejected([{ field: EMPLOYEE_FILTER, op: 'gt', values: ['1'] }]);
    });

    it('the wrong number of values', () => {
      rejected([{ field: 'totalDays', op: 'between', values: ['1'] }]);
      rejected([{ field: 'totalDays', op: 'gt', values: ['1', '2'] }]);
    });

    it('values that are not numbers or dates, or a range the wrong way round', () => {
      rejected([{ field: 'totalDays', op: 'gt', values: ['lots'] }]);
      rejected([{ field: 'startDate', op: 'gt', values: ['next week'] }]);
      rejected([{ field: 'startDate', op: 'gt', values: ['2026-02-30x'] }]);
      rejected([{ field: 'totalDays', op: 'between', values: ['9', '3'] }]);
      rejected([
        {
          field: 'startDate',
          op: 'between',
          values: ['2026-05-01', '2026-01-01'],
        },
      ]);
    });

    it('a field the dataset does not have', () => {
      rejected([{ field: 'salary', values: ['1'] }]);
    });
  });
});

describe('what the catalog says about filters', () => {
  const catalog = describeCatalog(REPORT_DATASETS, everything);

  it('gives every field the operators its kind allows', () => {
    for (const dataset of catalog) {
      for (const field of dataset.fields) {
        expect(field.operators).toEqual(operatorsFor(field.kind));
        expect(field.operators.every((op) => FILTER_OPS.includes(op))).toBe(
          true,
        );
      }
    }
  });

  it('lists shared dimensions only where the field really is there', () => {
    for (const dataset of catalog) {
      for (const { dimension, field } of dataset.shared) {
        const found = dataset.fields.find((f) => f.key === field);
        expect(found).toBeDefined();
        expect(found?.kind).toBe('category');
        expect(['department', 'branch']).toContain(dimension);
      }
    }
    const byKey = (key: string) => catalog.find((d) => d.key === key)!;
    expect(byKey('leave').shared.map((s) => s.dimension)).toEqual([
      'department',
    ]);
    expect(byKey('employees').shared.map((s) => s.dimension)).toEqual([
      'department',
      'branch',
    ]);
  });
});
