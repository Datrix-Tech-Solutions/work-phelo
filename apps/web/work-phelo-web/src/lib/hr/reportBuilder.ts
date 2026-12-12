import {
  Aggregation,
  COUNT_FIELD,
  ChartType,
  EMPLOYEE_FILTER,
  Granularity,
  ReportBlock,
  ReportCatalogDataset,
  ReportCatalogField,
  ReportFilter,
  ReportFilterOp,
  ReportLevelFilter,
  ReportMeasure,
  ReportType,
} from '@/types/reports';
import { datasetModule } from '@/lib/analytics/modules';
import { formatDate } from '@/lib/formatters';

/**
 * Rules the builder form follows. They mirror the checks the API makes in
 * hr-service `report-engine.ts`, so the form only offers what the server will accept.
 */

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  BAR: 'Bar',
  BAR_HORIZONTAL: 'Horizontal bar',
  BAR_STACKED: 'Stacked bar',
  LINE: 'Line',
  AREA: 'Area',
  PIE: 'Pie',
  DONUT: 'Donut',
  SCATTER: 'Scatter',
  KPI: 'Single figure',
  COMBO: 'Bars and line',
};

export const AGGREGATION_LABELS: Record<Aggregation, string> = {
  count: 'Count',
  sum: 'Total',
  avg: 'Average',
  min: 'Lowest',
  max: 'Highest',
  distinct: 'Distinct count',
};

export const GRANULARITY_LABELS: Record<Granularity, string> = {
  day: 'Day',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
};

/** Mirrors the most values a chart or summary takes. */
export const MAX_MEASURES = 4;
/** Values in a summary table. With something across the top it can only have one. */
export const MAX_PIVOT_VALUES = 4;

export const isOnePointChart = (type?: ChartType) => type === 'PIE' || type === 'DONUT';

/** A single figure takes no grouping, only one measure. */
export const isFigureChart = (type?: ChartType) => type === 'KPI';

const fieldsOfKind = (dataset: ReportCatalogDataset, ...kinds: ReportCatalogField['kind'][]) =>
  dataset.fields.filter((field) => kinds.includes(field.kind));

export const groupableFields = (dataset: ReportCatalogDataset, chartType?: ChartType) =>
  chartType === 'LINE' || chartType === 'AREA'
    ? fieldsOfKind(dataset, 'date')
    : fieldsOfKind(dataset, 'category', 'date');

export const numberFields = (dataset: ReportCatalogDataset) => fieldsOfKind(dataset, 'number');

/** Why a chart type can't be used with this dataset, or null when it can. */
export function chartTypeProblem(dataset: ReportCatalogDataset, chartType: ChartType) {
  if (
    (chartType === 'LINE' || chartType === 'AREA') &&
    fieldsOfKind(dataset, 'date').length === 0
  ) {
    return 'No date field';
  }
  if (chartType === 'SCATTER' && numberFields(dataset).length < 2) {
    return 'Needs two number fields';
  }
  return null;
}

export const defaultGranularity = (): Granularity => 'month';

/** A fresh, empty table block for a dataset. */
export const emptyTableBlock = (dataset: ReportCatalogDataset): ReportBlock => ({
  dataset: dataset.key,
  columns: dataset.fields.slice(0, 4).map((field) => field.key),
});

/** What each dataset starts on, so a new chart is useful before anything is customised. */
const CHART_DEFAULTS: Record<string, { groupBy: string; measure?: ReportMeasure }> = {
  employees: { groupBy: 'department' },
  leave: { groupBy: 'leaveType', measure: { field: 'totalDays', aggregation: 'sum' } },
  attendance: { groupBy: 'department', measure: { field: 'hoursWorked', aggregation: 'sum' } },
  payroll: { groupBy: 'department', measure: { field: 'netSalary', aggregation: 'sum' } },
  leaveBalances: { groupBy: 'leaveType', measure: { field: 'remainingDays', aggregation: 'sum' } },
  applications: { groupBy: 'vacancy' },
  appraisals: { groupBy: 'department', measure: { field: 'finalScore', aggregation: 'avg' } },
  exits: { groupBy: 'exitType' },
  assets: { groupBy: 'type' },
  payrollLines: { groupBy: 'component', measure: { field: 'amount', aggregation: 'sum' } },
  timeEntries: { groupBy: 'programme', measure: { field: 'hours', aggregation: 'sum' } },
  projectTasks: { groupBy: 'status' },
  'marketing.prospects': { groupBy: 'pipelineStage' },
  'marketing.pipeline': {
    groupBy: 'product',
    measure: { field: 'expectedValue', aggregation: 'sum' },
  },
  'marketing.clients': { groupBy: 'businessType' },
  'marketing.interactions': { groupBy: 'medium' },
  'marketing.followUps': { groupBy: 'status' },
  'accounting.ledger': { groupBy: 'category', measure: { field: 'net', aggregation: 'sum' } },
  'accounting.receivables': {
    groupBy: 'customer',
    measure: { field: 'total', aggregation: 'sum' },
  },
  'accounting.payables': { groupBy: 'vendor', measure: { field: 'total', aggregation: 'sum' } },
  'accounting.cashbook': { groupBy: 'type', measure: { field: 'amount', aggregation: 'sum' } },
};

/** Limits the API puts on one filter. */
export const MAX_FILTER_VALUES = 100;

/**
 * What a dataset can be filtered by: every field the service gives an operator for. A service
 * that only filters by list says nothing about operators, and then only categories qualify.
 */
export const filterableFields = (dataset: ReportCatalogDataset) =>
  dataset.fields.filter((field) =>
    field.operators ? field.operators.length > 0 : field.kind === 'category',
  );

/** The operators a field offers, the usual one first. */
export const opsFor = (field: ReportCatalogField | undefined): ReportFilterOp[] =>
  field?.operators?.length ? field.operators : ['in'];

const OP_LABELS: Record<ReportFilterOp, string> = {
  in: 'Is any of',
  notIn: 'Is none of',
  eq: 'Equals',
  neq: 'Does not equal',
  contains: 'Contains',
  gt: 'Greater than',
  lt: 'Less than',
  between: 'Between',
};

/** An operator in words; on dates, greater and less read as after and before. */
export const opLabel = (op: ReportFilterOp, kind?: ReportCatalogField['kind']) => {
  if (kind === 'date' && op === 'gt') return 'After';
  if (kind === 'date' && op === 'lt') return 'Before';
  return OP_LABELS[op];
};

/** Whether a filter says enough to narrow anything: the right number of values, none blank. */
export function isFilterActive(filter: ReportFilter) {
  const op = filter.op ?? 'in';
  const { values } = filter;
  if (values.some((value) => value.trim() === '')) return false;
  if (op === 'in' || op === 'notIn') return values.length > 0;
  return values.length === (op === 'between' ? 2 : 1);
}

/** The filters that narrow something. Ones still being filled in are left out of what is asked. */
export const activeFilters = (block: ReportBlock) => (block.filters ?? []).filter(isFilterActive);

/**
 * Adds the filters set for the whole report to an analysis, for the ones its data has a field
 * for. The rest are not touched: nothing is matched by name, only by what the data declares.
 */
export function applyReportFilters(
  block: ReportBlock,
  reportFilters: ReportLevelFilter[] | undefined,
  dataset: ReportCatalogDataset | undefined,
): ReportBlock {
  const added = (reportFilters ?? []).flatMap((filter) => {
    const link = dataset?.shared?.find((s) => s.dimension === filter.dimension);
    return link && filter.values.length > 0
      ? [{ field: link.field, op: filter.op, values: filter.values }]
      : [];
  });
  return added.length ? { ...block, filters: [...(block.filters ?? []), ...added] } : block;
}

/** What a shared dimension is called: what most of the data carrying it calls its field. */
export function dimensionLabels(datasets: ReportCatalogDataset[]) {
  const counts = new Map<string, Map<string, number>>();
  for (const dataset of datasets) {
    for (const { dimension, field } of dataset.shared ?? []) {
      const name = dataset.fields.find((f) => f.key === field)?.label ?? dimension;
      const byName = counts.get(dimension) ?? new Map<string, number>();
      byName.set(name, (byName.get(name) ?? 0) + 1);
      counts.set(dimension, byName);
    }
  }
  return new Map(
    [...counts].map(([dimension, byName]) => [
      dimension,
      [...byName].sort((a, b) => b[1] - a[1])[0][0],
    ]),
  );
}

/** Which analyses a report filter on a dimension reaches, and which it leaves alone. */
export function filterReach(
  dimension: string,
  blocks: ReportBlock[],
  datasets: ReportCatalogDataset[],
) {
  const reached: ReportBlock[] = [];
  const missed: ReportBlock[] = [];
  for (const block of blocks) {
    const dataset = datasets.find((d) => d.key === block.dataset);
    (dataset?.shared?.some((s) => s.dimension === dimension) ? reached : missed).push(block);
  }
  return { reached, missed };
}

const selectedNoun = (datasetKey: string, count: number) => {
  if (datasetModule(datasetKey) === 'hr') return count === 1 ? 'employee' : 'employees';
  return count === 1 ? 'person' : 'people';
};

/**
 * The fields to offer where picking particular people is also on offer. A plain field naming the
 * same people is left out, or the list would show them twice.
 */
export const fieldsBesidePeople = (dataset: ReportCatalogDataset, fields: ReportCatalogField[]) =>
  fields.filter((field) => !dataset.byEmployee || field.label !== dataset.personLabel);

const captionValue = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value) : value;

/** A block's filters in words, with employee ids turned into names; empty when none narrow it. */
export function filterCaption(block: ReportBlock, employeeNames?: Map<string, string>) {
  return activeFilters(block)
    .map((filter) => {
      const op = filter.op ?? 'in';
      let { values } = filter;
      if (filter.field === EMPLOYEE_FILTER) {
        const names = values.map((id) => employeeNames?.get(id));
        // Ids mean nothing to a reader, so they're only counted until every name is known.
        if (names.some((name) => !name)) {
          const counted = `${values.length} ${selectedNoun(block.dataset, values.length)}`;
          return op === 'notIn' ? `not ${counted}` : `${counted} selected`;
        }
        values = names as string[];
      }
      const shown = values.slice(0, 3).map(captionValue).join(', ');
      const list = values.length > 3 ? `${shown} +${values.length - 3} more` : shown;
      switch (op) {
        case 'notIn':
        case 'neq':
          return `not ${list}`;
        case 'contains':
          return `containing “${list}”`;
        case 'gt':
          return `above ${list}`;
        case 'lt':
          return `below ${list}`;
        case 'between':
          return `${captionValue(values[0])} to ${captionValue(values[1])}`;
        default:
          return list;
      }
    })
    .join(' · ');
}

const countMeasure = (): ReportMeasure => ({ field: COUNT_FIELD, aggregation: 'count' });

/**
 * What a second measure starts on: something the chart isn't already showing. Null when the
 * dataset has no number to set beside a count of records.
 */
export function comparisonMeasure(
  dataset: ReportCatalogDataset,
  first: ReportMeasure | undefined,
): ReportMeasure | null {
  if (first?.field !== COUNT_FIELD) return countMeasure();
  const numbers = numberFields(dataset);
  const preset = CHART_DEFAULTS[dataset.key]?.measure;
  if (preset && numbers.some((field) => field.key === preset.field)) return { ...preset };
  return numbers[0] ? { field: numbers[0].key, aggregation: 'sum' } : null;
}

/**
 * Moves a chart block to another chart type, keeping whatever still fits. Scatter has its own
 * fields, and line and area can only be grouped by a date.
 */
export function withChartType(
  dataset: ReportCatalogDataset,
  block: ReportBlock,
  chartType: ChartType,
): ReportBlock {
  const base = { dataset: block.dataset, title: block.title, filters: block.filters, chartType };
  if (chartType === 'SCATTER') {
    const [x, y] = numberFields(dataset);
    return { ...base, scatter: { x: x?.key ?? '', y: y?.key ?? '' } };
  }
  if (chartType === 'KPI') {
    // One figure over everything: grouping goes, and the first measure stays.
    return { ...base, measures: [block.measures?.[0] ?? countMeasure()] };
  }
  const allowed = groupableFields(dataset, chartType);
  const group = allowed.find((field) => field.key === block.groupBy?.field) ?? allowed[0];
  let measures = block.measures?.length ? block.measures : [countMeasure()];
  // Bars and a line need something to be the line.
  if (chartType === 'COMBO' && measures.length < 2) {
    const other = comparisonMeasure(dataset, measures[0]);
    if (other) measures = [...measures, other];
  }
  return {
    ...base,
    groupBy: group
      ? {
          field: group.key,
          granularity:
            group.kind === 'date'
              ? (block.groupBy?.granularity ?? defaultGranularity())
              : undefined,
        }
      : undefined,
    measures: measures.slice(0, isOnePointChart(chartType) ? 1 : MAX_MEASURES),
  };
}

/**
 * A fresh chart block for a dataset. Falls back to counting records by the first category when
 * the usual field isn't there (a field the user has no permission for is left out of the catalog).
 */
export function emptyChartBlock(
  dataset: ReportCatalogDataset,
  chartType: ChartType = 'BAR',
): ReportBlock {
  const preset = CHART_DEFAULTS[dataset.key];
  const measure = preset?.measure;
  const available = numberFields(dataset).some((field) => field.key === measure?.field);
  return withChartType(
    dataset,
    {
      dataset: dataset.key,
      groupBy: preset ? { field: preset.groupBy } : undefined,
      measures: measure && available ? [{ ...measure }] : [countMeasure()],
    },
    chartTypeProblem(dataset, chartType) ? 'BAR' : chartType,
  );
}

/** A fresh summary table: the dataset's usual grouping down the side, nothing across the top. */
export function emptyPivotBlock(dataset: ReportCatalogDataset): ReportBlock {
  const { groupBy, measures } = emptyChartBlock(dataset);
  return {
    dataset: dataset.key,
    pivot: { rows: groupBy ?? { field: '' }, values: [measures?.[0] ?? countMeasure()] },
  };
}

/** What still needs picking before a block can run, or null when it's ready. */
export function blockProblem(
  block: ReportBlock,
  dataset: ReportCatalogDataset | undefined,
): string | null {
  if (!dataset) return 'Pick a dataset.';

  if (blockKind(block) === 'TABLE' && block.pivot) {
    if (!block.pivot.rows.field) return 'Pick what goes down the side.';
    const values = pivotValuesOf(block.pivot);
    if (values.length === 0) return 'Pick what to add up.';
    if (block.pivot.columns && values.length > 1) {
      return 'With something across the top, a summary can only have one value.';
    }
    return null;
  }
  if (blockKind(block) === 'TABLE') {
    return (block.columns?.length ?? 0) === 0 ? 'Pick at least one column.' : null;
  }

  if (block.chartType === 'SCATTER') {
    return block.scatter?.x && block.scatter?.y ? null : 'Pick an X and a Y field.';
  }
  if (block.chartType === 'KPI') {
    return (block.measures?.length ?? 0) === 1 ? null : 'Pick what to show.';
  }
  if (!block.groupBy?.field) return 'Pick what to group by.';
  const group = dataset.fields.find((field) => field.key === block.groupBy?.field);
  if (group?.kind === 'date' && !block.groupBy.granularity) return 'Pick how to group the date.';
  if ((block.measures?.length ?? 0) === 0) return 'Pick a measure.';
  if (block.chartType === 'COMBO' && (block.measures?.length ?? 0) < 2) {
    return 'Pick a second value for the line.';
  }
  return null;
}

/** A block's layout with one setting changed; clearing the last one leaves no layout at all. */
export function layoutWith(
  block: ReportBlock,
  change: Partial<NonNullable<ReportBlock['layout']>>,
): ReportBlock['layout'] {
  const next = { ...block.layout, ...change };
  const kept = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** A summary's values, whichever way they were saved. */
export const pivotValuesOf = (pivot: NonNullable<ReportBlock['pivot']>): ReportMeasure[] =>
  pivot.values ?? (pivot.value ? [pivot.value] : []);

/** A chart has a chart type; anything else is a table, listed or summed up. */
export const blockKind = (block: ReportBlock): ReportType => (block.chartType ? 'CHART' : 'TABLE');

/** A name for an analysis that hasn't been titled: what it shows, and how. */
export function analysisName(
  block: ReportBlock,
  dataset: ReportCatalogDataset | undefined,
  position: number,
) {
  if (block.title) return block.title;
  const how = block.chartType
    ? CHART_TYPE_LABELS[block.chartType]
    : block.pivot
      ? 'Summary'
      : 'Table';
  return [dataset?.label ?? `Analysis ${position}`, how].join(' · ');
}

/** A fresh id for an analysis. */
export const newAnalysisId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Gives an id to every analysis that lacks one, such as those in reports saved before ids. */
export const withIds = (blocks: ReportBlock[]): ReportBlock[] =>
  blocks.map((block) => (block.id ? block : { ...block, id: newAnalysisId() }));

/** A copy that lives on its own: new id, same settings, nothing shared with the original. */
export const copyAnalysis = (block: ReportBlock): ReportBlock => ({
  ...structuredClone(block),
  id: newAnalysisId(),
  title: block.title ? `${block.title} (copy)` : undefined,
});

/**
 * What a block asks the server, and nothing about how it is drawn or named. Two analyses that
 * ask the same thing share one answer, and moving or renaming one never asks again.
 */
export function runnableBlock(block: ReportBlock): ReportBlock {
  const rest = { ...block };
  delete rest.id;
  delete rest.layout;
  delete rest.display;
  delete rest.title;
  // Filters still being filled in aren't asked yet, and "is any of" is what no operator means,
  // so a service that predates operators is never sent one it doesn't know.
  const filters = activeFilters(block).map(({ field, op, values }) =>
    op && op !== 'in' ? { field, op, values } : { field, values },
  );
  if (filters.length > 0) rest.filters = filters;
  else delete rest.filters;
  // One value is sent the way it always was, so a service that predates several accepts it.
  if (rest.pivot) {
    const { rows, columns } = rest.pivot;
    const values = pivotValuesOf(rest.pivot);
    rest.pivot = {
      rows,
      ...(columns ? { columns } : {}),
      ...(values.length === 1 ? { value: values[0] } : { values }),
    };
  }
  return rest;
}

export const measureLabel = (
  dataset: ReportCatalogDataset | undefined,
  measure: { field: string; aggregation: Aggregation },
) => {
  if (measure.field === COUNT_FIELD) return 'Number of records';
  if (measure.field === EMPLOYEE_FILTER) {
    return `Distinct ${(dataset?.personLabel ?? 'Employee').toLowerCase()} count`;
  }
  const field = dataset?.fields.find((f) => f.key === measure.field);
  const name = (field?.label ?? measure.field).toLowerCase();
  if (measure.aggregation === 'distinct') return `Distinct ${name} count`;
  return `${AGGREGATION_LABELS[measure.aggregation]} ${name}`;
};

/** One sentence saying what a chart will show, for the choices made on the user's behalf. */
export function chartSummary(dataset: ReportCatalogDataset, block: ReportBlock) {
  const fieldName = (key?: string) =>
    (dataset.fields.find((f) => f.key === key)?.label ?? key ?? '').toLowerCase();

  if (block.chartType === 'SCATTER') {
    return `Showing ${fieldName(block.scatter?.y)} against ${fieldName(block.scatter?.x)}`;
  }
  if (block.chartType === 'KPI') {
    return `Showing ${measureLabel(dataset, block.measures?.[0] ?? { field: COUNT_FIELD, aggregation: 'count' }).toLowerCase()}`;
  }
  const measures = (block.measures ?? [])
    .map((measure) => measureLabel(dataset, measure).toLowerCase())
    .join(' and ');
  const per = block.groupBy?.granularity
    ? ` (per ${GRANULARITY_LABELS[block.groupBy.granularity].toLowerCase()})`
    : '';
  return `Showing ${measures} by ${fieldName(block.groupBy?.field)}${per}`;
}
