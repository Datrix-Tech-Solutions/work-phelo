import {
  Aggregation,
  COUNT_FIELD,
  ChartType,
  EMPLOYEE_FILTER,
  Granularity,
  ReportBlock,
  ReportCatalogDataset,
  ReportCatalogField,
  ReportMeasure,
  ReportSpec,
} from '@/types/reports';
import { datasetModule } from '@/lib/analytics/modules';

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
};

export const AGGREGATION_LABELS: Record<Aggregation, string> = {
  count: 'Count',
  sum: 'Total',
  avg: 'Average',
  min: 'Lowest',
  max: 'Highest',
};

export const GRANULARITY_LABELS: Record<Granularity, string> = {
  day: 'Day',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
};

export const MAX_MEASURES = 2;

export const isOnePointChart = (type?: ChartType) => type === 'PIE' || type === 'DONUT';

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
};

/** Limits the API puts on one filter. */
export const MAX_FILTER_VALUES = 100;

export const filterableFields = (dataset: ReportCatalogDataset) =>
  fieldsOfKind(dataset, 'category');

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

/** The picked values of a block's filters, for a heading; empty when nothing is filtered out. */
export function filterCaption(block: ReportBlock, employeeNames?: Map<string, string>) {
  return (block.filters ?? [])
    .filter((filter) => filter.values.length > 0)
    .map((filter) => {
      let { values } = filter;
      if (filter.field === EMPLOYEE_FILTER) {
        const names = values.map((id) => employeeNames?.get(id));
        // Ids mean nothing to a reader, so they're only counted until every name is known.
        if (names.some((name) => !name)) {
          return `${values.length} selected ${selectedNoun(block.dataset, values.length)}`;
        }
        values = names as string[];
      }
      const shown = values.slice(0, 3).join(', ');
      return values.length > 3 ? `${shown} +${values.length - 3} more` : shown;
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
  const allowed = groupableFields(dataset, chartType);
  const group = allowed.find((field) => field.key === block.groupBy?.field) ?? allowed[0];
  const measures = block.measures?.length ? block.measures : [countMeasure()];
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
    pivot: { rows: groupBy ?? { field: '' }, value: measures?.[0] ?? countMeasure() },
  };
}

/** What still needs picking before a block can run, or null when it's ready. */
export function blockProblem(
  block: ReportBlock,
  type: ReportSpec['type'],
  dataset: ReportCatalogDataset | undefined,
): string | null {
  if (!dataset) return 'Pick a dataset.';

  if (type === 'TABLE' && block.pivot) {
    return block.pivot.rows.field ? null : 'Pick what goes down the side.';
  }
  if (type === 'TABLE') {
    return (block.columns?.length ?? 0) === 0 ? 'Pick at least one column.' : null;
  }

  if (!block.chartType) return 'Pick a chart type.';
  if (block.chartType === 'SCATTER') {
    return block.scatter?.x && block.scatter?.y ? null : 'Pick an X and a Y field.';
  }
  if (!block.groupBy?.field) return 'Pick what to group by.';
  const group = dataset.fields.find((field) => field.key === block.groupBy?.field);
  if (group?.kind === 'date' && !block.groupBy.granularity) return 'Pick how to group the date.';
  if ((block.measures?.length ?? 0) === 0) return 'Pick a measure.';
  return null;
}

export const specProblem = (spec: ReportSpec, datasets: ReportCatalogDataset[]) => {
  if (spec.blocks.length === 0) return 'Add something to the report.';
  for (const block of spec.blocks) {
    const problem = blockProblem(
      block,
      spec.type,
      datasets.find((d) => d.key === block.dataset),
    );
    if (problem) return problem;
  }
  return null;
};

export const measureLabel = (
  dataset: ReportCatalogDataset | undefined,
  measure: { field: string; aggregation: Aggregation },
) => {
  if (measure.field === COUNT_FIELD) return 'Number of records';
  const field = dataset?.fields.find((f) => f.key === measure.field);
  return `${AGGREGATION_LABELS[measure.aggregation]} ${(field?.label ?? measure.field).toLowerCase()}`;
};

/** One sentence saying what a chart will show, for the choices made on the user's behalf. */
export function chartSummary(dataset: ReportCatalogDataset, block: ReportBlock) {
  const fieldName = (key?: string) =>
    (dataset.fields.find((f) => f.key === key)?.label ?? key ?? '').toLowerCase();

  if (block.chartType === 'SCATTER') {
    return `Showing ${fieldName(block.scatter?.y)} against ${fieldName(block.scatter?.x)}`;
  }
  const measures = (block.measures ?? [])
    .map((measure) => measureLabel(dataset, measure).toLowerCase())
    .join(' and ');
  const per = block.groupBy?.granularity
    ? ` (per ${GRANULARITY_LABELS[block.groupBy.granularity].toLowerCase()})`
    : '';
  return `Showing ${measures} by ${fieldName(block.groupBy?.field)}${per}`;
}
