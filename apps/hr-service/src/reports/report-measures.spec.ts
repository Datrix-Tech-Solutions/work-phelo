import { REPORT_DATASETS, ReportRow, getReportDataset } from './report-catalog';
import {
  AGGREGATIONS,
  CHART_TYPES,
  ChartResult,
  EMPLOYEE_FILTER,
  MAX_CHART_MEASURES,
  MAX_PIVOT_VALUES,
  PivotResult,
  ReportBlock,
  aggregationsFor,
  describeCatalog,
  runBlock,
  validateBlock,
} from './report-engine';

const leave = getReportDataset('leave')!;
const everything = () => true;

const record = (
  id: string,
  employee: string,
  department: string,
  leaveType: string,
  totalDays: number | null,
): ReportRow => ({
  employeeId: id,
  employee,
  department,
  leaveType,
  status: 'Approved',
  totalDays,
  startDate: new Date('2026-02-01'),
});

// Ama (1) takes three leaves; another Ama (2) shares her name; Kofi (3) has one with no days.
const rows = [
  record('1', 'Ama Mensah', 'Finance', 'Annual', 2),
  record('1', 'Ama Mensah', 'Finance', 'Sick', 4),
  record('1', 'Ama Mensah', 'Finance', 'Sick', 1),
  record('2', 'Ama Mensah', 'Sales', 'Annual', 6),
  record('3', 'Kofi Boateng', 'Sales', 'Annual', null),
];

const run = (block: ReportBlock) => {
  validateBlock(block, block.chartType ? 'CHART' : 'TABLE', everything);
  return runBlock(leave, rows, block, { truncated: false });
};

const refused = (block: ReportBlock, message: string | RegExp) =>
  expect(() =>
    validateBlock(block, block.chartType ? 'CHART' : 'TABLE', everything),
  ).toThrow(message);

describe('what can be worked out from each kind of field', () => {
  it('lets numbers be added, averaged and compared, and the rest only counted once each', () => {
    expect(aggregationsFor('number')).toEqual(['sum', 'avg', 'min', 'max']);
    expect(aggregationsFor('category')).toEqual(['distinct']);
    expect(aggregationsFor('text')).toEqual(['distinct']);
    expect(aggregationsFor('date')).toEqual([]);
    for (const kind of ['number', 'category', 'text', 'date'] as const) {
      expect(aggregationsFor(kind).every((a) => AGGREGATIONS.includes(a))).toBe(
        true,
      );
      // Counting records is its own thing, never a choice for a field.
      expect(aggregationsFor(kind)).not.toContain('count');
    }
  });

  it('puts it in the catalog for every field', () => {
    for (const dataset of describeCatalog(REPORT_DATASETS, everything)) {
      for (const field of dataset.fields) {
        expect(field.aggregations).toEqual(aggregationsFor(field.kind));
      }
    }
  });
});

describe('distinct count', () => {
  const chart = (field: string, group = 'department'): ChartResult =>
    run({
      dataset: 'leave',
      chartType: 'BAR',
      groupBy: { field: group },
      measures: [{ field, aggregation: 'distinct' }],
    }) as ChartResult;

  it('counts how many different values a category has', () => {
    const result = chart('leaveType');
    const by = Object.fromEntries(
      result.rows.map((r) => [r.group, r.values[0]]),
    );
    expect(by).toEqual({ Finance: 2, Sales: 1 });
    expect(result.measures[0].label).toBe('Distinct leave type count');
  });

  it('counts people by who they are, not by name', () => {
    const result = chart(EMPLOYEE_FILTER);
    const by = Object.fromEntries(
      result.rows.map((r) => [r.group, r.values[0]]),
    );
    // Two different Amas are two people; Finance has only the first.
    expect(by).toEqual({ Finance: 1, Sales: 2 });
    expect(result.measures[0].label).toBe('Distinct employee count');
  });

  it('is refused where it makes no sense', () => {
    refused(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: 'totalDays', aggregation: 'distinct' }],
      },
      "can't be measured that way",
    );
    refused(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: 'startDate', aggregation: 'distinct' }],
      },
      "can't be measured that way",
    );
    refused(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: 'leaveType', aggregation: 'sum' }],
      },
      "can't be measured that way",
    );
    refused(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: EMPLOYEE_FILTER, aggregation: 'sum' }],
      },
      'counted once each',
    );
  });

  it('is refused for people where a dataset has none', () => {
    // Applications are from candidates, not from employees.
    expect(getReportDataset('applications')!.employeeField).toBeUndefined();
    refused(
      {
        dataset: 'applications',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [{ field: EMPLOYEE_FILTER, aggregation: 'distinct' }],
      },
      'no people to count',
    );
  });
});

describe('charts with several measures', () => {
  it('compares up to the limit, and no more', () => {
    const measures = [
      { field: '__count', aggregation: 'count' as const },
      { field: 'totalDays', aggregation: 'sum' as const },
      { field: 'totalDays', aggregation: 'avg' as const },
      { field: 'leaveType', aggregation: 'distinct' as const },
    ];
    expect(MAX_CHART_MEASURES).toBe(4);
    const result = run({
      dataset: 'leave',
      chartType: 'BAR',
      groupBy: { field: 'department' },
      measures,
    }) as ChartResult;
    expect(result.measures).toHaveLength(4);
    const finance = result.rows.find((r) => r.group === 'Finance')!;
    expect(finance.values).toEqual([3, 7, 2.33, 2]);

    refused(
      {
        dataset: 'leave',
        chartType: 'BAR',
        groupBy: { field: 'department' },
        measures: [...measures, { field: 'totalDays', aggregation: 'max' }],
      },
      'at most 4',
    );
  });
});

describe('summary tables with several values', () => {
  const summary = (values: { field: string; aggregation: string }[]) =>
    run({
      dataset: 'leave',
      pivot: { rows: { field: 'department' }, values: values as never },
    }) as PivotResult;

  const values = [
    { field: '__count', aggregation: 'count' },
    { field: 'totalDays', aggregation: 'sum' },
    { field: EMPLOYEE_FILTER, aggregation: 'distinct' },
  ];

  it('puts the values side by side, with each one totalled down the page', () => {
    const result = summary(values);
    expect(result.valuesAreColumns).toBe(true);
    expect(result.columnLabel).toBeNull();
    expect(result.columns).toEqual([
      'Number of records',
      'Total days',
      'Distinct employee count',
    ]);
    expect(result.valueLabels).toEqual(result.columns);
    const by = Object.fromEntries(result.rows.map((r) => [r.label, r.values]));
    expect(by).toEqual({ Finance: [3, 7, 1], Sales: [2, 6, 2] });
    // Counted once across the whole page: person 1, 2 and 3.
    expect(result.totals).toEqual([5, 13, 3]);
  });

  it('gives no total to a row, since different things added together mean nothing', () => {
    const result = summary(values);
    expect(result.rows.every((r) => r.total === null)).toBe(true);
    expect(result.total).toBeNull();
  });

  it('still totals an ordinary summary the way it always did', () => {
    const one = run({
      dataset: 'leave',
      pivot: {
        rows: { field: 'department' },
        columns: { field: 'leaveType' },
        value: { field: 'totalDays', aggregation: 'sum' },
      },
    }) as PivotResult;
    expect(one.valuesAreColumns).toBe(false);
    expect(one.columns).toEqual(['Annual', 'Sick']);
    expect(one.total).toBe(13);
    expect(one.valueLabels).toEqual(['Total days']);
  });

  it('accepts one value written either way', () => {
    const asValue = run({
      dataset: 'leave',
      pivot: { rows: { field: 'department' }, value: values[1] as never },
    }) as PivotResult;
    const asValues = summary([values[1]]);
    expect(asValues.rows).toEqual(asValue.rows);
    expect(asValues.valuesAreColumns).toBe(false);
  });

  describe('refuses', () => {
    const pivot = (extra: object) =>
      ({
        dataset: 'leave',
        pivot: { rows: { field: 'department' }, ...extra },
      }) as ReportBlock;

    it('several values with something across the top', () => {
      refused(
        pivot({ columns: { field: 'leaveType' }, values: values.slice(0, 2) }),
        'only have one value',
      );
    });

    it('no value, both ways of giving one, too many, or the same one twice', () => {
      refused(pivot({}), 'Pick what the summary adds up');
      refused(pivot({ value: values[0], values: [values[1]] }), 'not both');
      refused(
        pivot({
          values: Array.from({ length: MAX_PIVOT_VALUES + 1 }, (_, i) => ({
            field: 'totalDays',
            aggregation: ['sum', 'avg', 'min', 'max'][i % 4],
          })),
        }),
        'at most 4',
      );
      refused(pivot({ values: [values[1], values[1]] }), 'only be added once');
    });

    it('a value that does not fit its field', () => {
      refused(
        pivot({ values: [{ field: 'leaveType', aggregation: 'sum' }] }),
        "can't be measured that way",
      );
    });
  });
});

describe('single figure (KPI) and combined charts', () => {
  const kpi = (extra: object = {}) =>
    ({
      dataset: 'leave',
      chartType: 'KPI',
      measures: [{ field: 'totalDays', aggregation: 'sum' }],
      ...extra,
    }) as ReportBlock;

  it('is offered in the catalog', () => {
    expect(CHART_TYPES).toEqual(expect.arrayContaining(['KPI', 'COMBO']));
  });

  it('works out one figure over everything', () => {
    const result = run(kpi()) as ChartResult;
    expect(result.groupBy).toBeNull();
    expect(result.rows).toEqual([{ group: 'All', values: [13] }]);
    const count = run(
      kpi({ measures: [{ field: '__count', aggregation: 'count' }] }),
    ) as ChartResult;
    expect(count.rows[0].values).toEqual([5]);
    const people = run(
      kpi({ measures: [{ field: EMPLOYEE_FILTER, aggregation: 'distinct' }] }),
    ) as ChartResult;
    expect(people.rows[0].values).toEqual([3]);
  });

  it('has no figure when nothing matches', () => {
    const result = runBlock(leave, [], kpi(), {
      truncated: false,
    }) as ChartResult;
    expect(result.rows[0].values).toEqual([null]);
  });

  it('refuses grouping, or anything but one measure', () => {
    refused(kpi({ groupBy: { field: 'department' } }), 'nothing to group by');
    refused(kpi({ measures: [] }), 'exactly one measure');
    refused(
      kpi({
        measures: [
          { field: 'totalDays', aggregation: 'sum' },
          { field: 'totalDays', aggregation: 'avg' },
        ],
      }),
      'exactly one measure',
    );
  });

  it('combined charts group like bars and need two measures', () => {
    const combo = {
      dataset: 'leave',
      chartType: 'COMBO',
      groupBy: { field: 'department' },
      measures: [
        { field: 'totalDays', aggregation: 'sum' },
        { field: '__count', aggregation: 'count' },
      ],
    } as ReportBlock;
    const result = run(combo) as ChartResult;
    expect(result.measures).toHaveLength(2);
    expect(result.rows.find((r) => r.group === 'Finance')!.values).toEqual([
      7, 3,
    ]);
    refused(
      { ...combo, measures: [combo.measures![0]] },
      'at least two measures',
    );
  });

  it('accepts how a chart is sized and shown, and nothing else', () => {
    const sized = kpi({
      layout: { height: 360 },
      display: { numberFormat: 'compact' },
    });
    expect(() => validateBlock(sized, 'CHART', everything)).not.toThrow();
  });
});
