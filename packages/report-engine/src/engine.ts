import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  ReportDatasetSchema,
  ReportField,
  ReportFieldKind,
  ReportRow,
  ReportValue,
} from './datasets';

/**
 * Validates a report block against the catalog and turns loaded rows into table rows or chart
 * series. Pure: no database, no request, so every rule here is covered by plain unit tests.
 */

export const REPORT_TYPES = ['TABLE', 'CHART'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const CHART_TYPES = [
  'BAR',
  'BAR_HORIZONTAL',
  'BAR_STACKED',
  'LINE',
  'AREA',
  'PIE',
  'DONUT',
  'SCATTER',
  /** One figure, no grouping. */
  'KPI',
  /** The first measure as bars, the others as lines. */
  'COMBO',
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

import { FilterSpec, filterProblem, opOf, operatorsFor, passes } from './filters';

export const AGGREGATIONS = ['count', 'sum', 'avg', 'min', 'max', 'distinct'] as const;
export type Aggregation = (typeof AGGREGATIONS)[number];

/**
 * What can be worked out from a field of each kind. Numbers can be added up and compared;
 * categories and text can only be counted once each ("how many different"). Counting records
 * needs no field at all, and dates are for grouping and filtering, not measuring.
 */
export const AGGREGATIONS_BY_KIND: Record<ReportFieldKind, readonly Aggregation[]> = {
  number: ['sum', 'avg', 'min', 'max'],
  category: ['distinct'],
  text: ['distinct'],
  date: [],
};

export const aggregationsFor = (kind: ReportFieldKind) => AGGREGATIONS_BY_KIND[kind];

export const GRANULARITIES = ['day', 'month', 'quarter', 'year'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** The key a block uses for "count of records". It is not a catalog field. */
export const COUNT_FIELD = '__count';

/** The filter key for picking particular employees. Its values are employee ids. */
export const EMPLOYEE_FILTER = '__employee';

export const MAX_CHART_MEASURES = 4;
/** Values in a summary table. With something across the top it can only have one. */
export const MAX_PIVOT_VALUES = 4;
export const MAX_BLOCKS_PER_REPORT = 12;
export const MAX_PIVOT_ROWS = 500;
export const MAX_PIVOT_COLUMNS = 50;
export const MAX_TABLE_COLUMNS = 20;
export const MAX_SCATTER_POINTS = 2_000;
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export interface ReportGrouping {
  field: string;
  granularity?: Granularity;
}

export interface ReportMeasureSpec {
  field: string;
  aggregation: Aggregation;
}

/** A table summed up by one thing down the side and, optionally, another across the top. */
export interface ReportPivot {
  /** `EMPLOYEE_FILTER` here means one row for each employee. */
  rows: ReportGrouping;
  columns?: ReportGrouping;
  /** One value. Kept so summaries saved with a single `value` still run. */
  value?: ReportMeasureSpec;
  /** Several values, which then sit side by side across the top (so there are no columns). */
  values?: ReportMeasureSpec[];
}

/** A summary table's values, whichever way they were written. */
export const pivotValues = (pivot: ReportPivot): ReportMeasureSpec[] =>
  pivot.values ?? (pivot.value ? [pivot.value] : []);

/** How wide an analysis sits on the report canvas, in places. Only how it is drawn, never what it shows. */
export const LAYOUT_PLACES = [1, 1.5, 2] as const;
export type LayoutPlaces = (typeof LAYOUT_PLACES)[number];

/** How tall a chart is drawn, in pixels. */
export const LAYOUT_HEIGHTS = [240, 360, 480] as const;
export type LayoutHeight = (typeof LAYOUT_HEIGHTS)[number];

export interface ReportBlockLayout {
  /** Overrides the width the chart would otherwise get from its type and size. */
  places?: LayoutPlaces;
  /** Overrides the height the chart would otherwise get from its type and size. */
  height?: LayoutHeight;
}

export const NUMBER_FORMATS = ['full', 'compact'] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

/** How an analysis looks. Only ever how it is drawn, never what it shows. */
export interface ReportBlockDisplay {
  /** Figures in full (12,345) or shortened (12.3K). */
  numberFormat?: NumberFormat;
}

export interface ReportBlock {
  /** Names an analysis within its report, so it can be edited, moved and copied on its own. */
  id?: string;
  dataset: string;
  title?: string;
  /** Where and how large it is drawn. The engine ignores it. */
  layout?: ReportBlockLayout;
  /** How it looks. The engine ignores it. */
  display?: ReportBlockDisplay;
  // Table blocks
  columns?: string[];
  sort?: { field: string; direction: 'asc' | 'desc' };
  pivot?: ReportPivot;
  // Chart blocks
  chartType?: ChartType;
  groupBy?: { field: string; granularity?: Granularity };
  measures?: { field: string; aggregation: Aggregation }[];
  scatter?: { x: string; y: string; label?: string };
  // Any block
  filters?: FilterSpec[];
}

export type CanUse = (rule: string) => boolean;

export type ReportColumn = { key: string; label: string; kind: string };

export interface TableResult {
  type: 'TABLE';
  dataset: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  total: number;
  page: number;
  pageSize: number;
  truncated: boolean;
}

export interface ChartResult {
  type: 'CHART';
  dataset: string;
  chartType: ChartType;
  groupBy: {
    key: string;
    label: string;
    granularity: Granularity | null;
  } | null;
  measures: { key: string; label: string }[];
  /** One row per group, with one value per measure in `measures` order. */
  rows: { group: string; values: (number | null)[] }[];
  /** Scatter only: one point per record. */
  points?: { label: string | null; x: number; y: number }[];
  truncated: boolean;
}

export interface PivotResult {
  type: 'PIVOT';
  dataset: string;
  rowLabel: string;
  columnLabel: string | null;
  valueLabel: string;
  /** One for each value, in order. */
  valueLabels: string[];
  /** With several values they are the columns, so a row has no single total to show. */
  valuesAreColumns: boolean;
  /** Empty when nothing is across the top; each row then only has its total. */
  columns: string[];
  rows: { label: string; values: (number | null)[]; total: number | null }[];
  /** One per column, then `total` for everything. Worked out from the records themselves. */
  totals: (number | null)[];
  total: number | null;
  cut: { rows: boolean; columns: boolean };
  truncated: boolean;
}

export type ReportResult = TableResult | ChartResult | PivotResult;

const bad = (message: string): never => {
  throw new BadRequestException(message);
};

const findDataset = <D extends ReportDatasetSchema>(datasets: readonly D[], key: string): D => {
  const dataset = datasets.find((candidate) => candidate.key === key);
  return dataset ?? bad(`Unknown dataset "${key}".`);
};

const fieldMap = (dataset: ReportDatasetSchema) =>
  new Map(dataset.fields.map((field) => [field.key, field]));

const requireField = (
  fields: Map<string, ReportField>,
  key: string,
  what: string,
  canUse: CanUse,
): ReportField => {
  const field = fields.get(key);
  if (!field) return bad(`Unknown field "${key}" used as ${what}.`);
  if (field.requires && !canUse(field.requires)) {
    throw new ForbiddenException(`You don't have permission to use the "${field.label}" field.`);
  }
  return field;
};

const canUseDataset = (dataset: ReportDatasetSchema, canUse: CanUse) =>
  !dataset.requires || dataset.requires.some((rule) => canUse(rule));

/** Datasets and fields this user may use. Powers the catalog endpoint the form is built from. */
export function describeCatalog(datasets: readonly ReportDatasetSchema[], canUse: CanUse) {
  return datasets
    .filter((dataset) => canUseDataset(dataset, canUse))
    .map((dataset) => ({
      key: dataset.key,
      label: dataset.label,
      description: dataset.description,
      dateField: dataset.dateField,
      byEmployee: !!dataset.employeeField,
      /** The field holding the person's name. It can be listed, but counting names counts people wrongly. */
      personField: dataset.employeeField,
      personLabel: dataset.personLabel,
      fields: dataset.fields
        .filter((field) => !field.requires || canUse(field.requires))
        .map(({ key, label, kind }) => ({
          key,
          label,
          kind,
          // What a filter on this field can say, so a form never has to know.
          operators: operatorsFor(kind),
          // And what it can be worked out as, when it is made a value.
          aggregations: aggregationsFor(kind),
        })),
      shared: dataset.shared ?? [],
    }));
}

/** The dataset, once it's known to exist, belong to employees and be open to this user. */
export function employeeDataset<D extends ReportDatasetSchema>(
  datasets: readonly D[],
  key: string,
  canUse: CanUse,
): D {
  const dataset = findDataset(datasets, key);
  if (!canUseDataset(dataset, canUse)) {
    throw new ForbiddenException(`You don't have permission to report on ${dataset.label}.`);
  }
  if (!dataset.employeeField) {
    return bad(`${dataset.label} can't be narrowed to employees.`);
  }
  return dataset;
}

/** The employees found in a dataset's rows, once each, for the picker. */
export function listEmployees(dataset: ReportDatasetSchema, rows: ReportRow[]) {
  const nameField = dataset.employeeField as string;
  const found = new Map<string, { id: string; name: string; detail: string | null }>();
  for (const row of rows) {
    const id = row.employeeId;
    if (typeof id !== 'string' || found.has(id)) continue;
    // Enough to tell apart two people with the same name.
    const detail = [row.employeeNumber, row.department]
      .filter((value) => typeof value === 'string' && value)
      .join(' · ');
    found.set(id, {
      id,
      name: String(row[nameField] ?? ''),
      detail: detail || null,
    });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function checkGrouping(
  fields: Map<string, ReportField>,
  group: ReportGrouping,
  what: string,
  canUse: CanUse,
) {
  const field = requireField(fields, group.field, what, canUse);
  if (field.kind !== 'category' && field.kind !== 'date') {
    bad(`"${field.label}" can't be used as ${what}.`);
  }
  if (field.kind === 'date' && !group.granularity) {
    bad(`Pick how to group "${field.label}" (day, month, quarter or year).`);
  }
  if (field.kind === 'category' && group.granularity) {
    bad(`"${field.label}" isn't a date, so it has no granularity.`);
  }
  return field;
}

function checkMeasure(
  dataset: ReportDatasetSchema,
  fields: Map<string, ReportField>,
  measure: ReportMeasureSpec,
  canUse: CanUse,
) {
  if (measure.field === COUNT_FIELD) {
    if (measure.aggregation !== 'count') {
      bad('Counting records can only be done with the count aggregation.');
    }
    return;
  }
  if (measure.field === EMPLOYEE_FILTER) {
    if (!dataset.employeeField) bad(`${dataset.label} has no people to count.`);
    if (measure.aggregation !== 'distinct') {
      bad('People can only be counted once each.');
    }
    return;
  }
  const field = requireField(fields, measure.field, 'a measure', canUse);
  if (measure.aggregation === 'count') {
    bad(`Use "Count of records" instead of counting "${field.label}".`);
  }
  if (!aggregationsFor(field.kind).includes(measure.aggregation)) {
    bad(`"${field.label}" can't be measured that way.`);
  }
}

/**
 * Checks a block is something the catalog allows and the user may run, and returns the dataset
 * it reads. Throws a 400 (or 403 for permissions) with a message the form can show.
 */
export function validateBlock<D extends ReportDatasetSchema>(
  datasets: readonly D[],
  block: ReportBlock,
  reportType: ReportType,
  canUse: CanUse,
): D {
  const dataset = findDataset(datasets, block.dataset);
  if (!canUseDataset(dataset, canUse)) {
    throw new ForbiddenException(`You don't have permission to report on ${dataset.label}.`);
  }
  const fields = fieldMap(dataset);

  for (const filter of block.filters ?? []) {
    if (filter.field === EMPLOYEE_FILTER) {
      employeeDataset(datasets, dataset.key, canUse);
      if (!['in', 'notIn'].includes(opOf(filter))) bad('People can only be included or left out.');
      continue;
    }
    const field = requireField(fields, filter.field, 'a filter', canUse);
    const problem = filterProblem(filter, field.kind, field.label);
    if (problem) bad(problem);
  }

  if (reportType === 'TABLE') {
    if (block.chartType || block.groupBy || block.measures || block.scatter) {
      bad('A table report can only hold table blocks.');
    }
    if (block.pivot) {
      const { rows, columns: across } = block.pivot;
      const values = pivotValues(block.pivot);
      if (block.pivot.value && block.pivot.values) {
        bad('Give a summary its value or its values, not both.');
      }
      if (values.length === 0) bad('Pick what the summary adds up.');
      if (values.length > MAX_PIVOT_VALUES) {
        bad(`A summary can show at most ${MAX_PIVOT_VALUES} values.`);
      }
      if (across && values.length > 1) {
        bad('With something across the top, a summary can only have one value.');
      }
      if (new Set(values.map((v) => `${v.field}:${v.aggregation}`)).size !== values.length) {
        bad('Each value can only be added once.');
      }
      if (block.columns || block.sort) {
        bad('A summary table has no column list or sort.');
      }
      if (rows.field === EMPLOYEE_FILTER) {
        employeeDataset(datasets, dataset.key, canUse);
        if (rows.granularity) bad('Employees have no granularity.');
      } else {
        checkGrouping(fields, rows, 'the rows', canUse);
      }
      if (across) {
        if (across.field === rows.field) {
          bad('Pick different things for the rows and the columns.');
        }
        checkGrouping(fields, across, 'the columns', canUse);
      }
      for (const value of values) checkMeasure(dataset, fields, value, canUse);
      return dataset;
    }
    const columns = block.columns ?? [];
    if (columns.length === 0) bad('Pick at least one column for the table.');
    if (columns.length > MAX_TABLE_COLUMNS) {
      bad(`A table can have at most ${MAX_TABLE_COLUMNS} columns.`);
    }
    if (new Set(columns).size !== columns.length) {
      bad('Each column can only be added once.');
    }
    for (const key of columns) requireField(fields, key, 'a column', canUse);
    if (block.sort) {
      requireField(fields, block.sort.field, 'the sort', canUse);
      if (!columns.includes(block.sort.field)) {
        bad('Sort by one of the columns in the table.');
      }
    }
    return dataset;
  }

  // Chart blocks.
  if (block.columns || block.sort || block.pivot) {
    bad('A chart report can only hold chart blocks.');
  }
  const chartType = block.chartType;
  if (!chartType) return bad('Pick a chart type.');

  if (chartType === 'SCATTER') {
    if (!block.scatter) return bad('A scatter chart needs an X and a Y field.');
    const x = requireField(fields, block.scatter.x, 'the X axis', canUse);
    const y = requireField(fields, block.scatter.y, 'the Y axis', canUse);
    if (x.kind !== 'number' || y.kind !== 'number') {
      bad('A scatter chart compares two number fields.');
    }
    if (block.scatter.label) {
      requireField(fields, block.scatter.label, 'the point label', canUse);
    }
    return dataset;
  }

  if (chartType === 'KPI') {
    if (block.groupBy) bad('A single figure has nothing to group by.');
    const kpi = block.measures ?? [];
    if (kpi.length !== 1) bad('A single figure takes exactly one measure.');
    checkMeasure(dataset, fields, kpi[0], canUse);
    return dataset;
  }

  if (!block.groupBy) return bad('Pick what to group the chart by.');
  const group = checkGrouping(fields, block.groupBy, 'the group-by', canUse);
  if ((chartType === 'LINE' || chartType === 'AREA') && group.kind !== 'date') {
    bad('Line and area charts need a date to group by.');
  }

  const measures = block.measures ?? [];
  if (measures.length === 0) bad('Pick at least one measure.');
  if (measures.length > MAX_CHART_MEASURES) {
    bad(`A chart can compare at most ${MAX_CHART_MEASURES} measures.`);
  }
  if (chartType === 'COMBO' && measures.length < 2) {
    bad('A combined chart needs at least two measures: bars and a line.');
  }
  if ((chartType === 'PIE' || chartType === 'DONUT') && measures.length !== 1) {
    bad('Pie and donut charts take exactly one measure.');
  }
  for (const measure of measures) checkMeasure(dataset, fields, measure, canUse);
  return dataset;
}

// ── Running ────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

/** The group a date falls in. Zero-padded so the labels sort in date order as plain strings. */
export function dateBucket(date: Date, granularity: Granularity): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  switch (granularity) {
    case 'year':
      return String(year);
    case 'quarter':
      return `${year}-Q${Math.ceil(month / 3)}`;
    case 'month':
      return `${year}-${pad(month)}`;
    case 'day':
      return `${year}-${pad(month)}-${pad(date.getUTCDate())}`;
  }
}

const asNumber = (value: ReportValue): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const round2 = (value: number) => Math.round(value * 100) / 100;

function aggregate(rows: ReportRow[], field: string, aggregation: Aggregation): number | null {
  if (aggregation === 'count') return rows.length;
  if (aggregation === 'distinct') {
    // People are counted by who they are, not by name; two of the same name are two people.
    const key = field === EMPLOYEE_FILTER ? 'employeeId' : field;
    const seen = new Set<string>();
    for (const row of rows) {
      const value = cellText(row[key]);
      if (value !== null && value !== '') seen.add(String(value));
    }
    return seen.size;
  }
  const values = rows
    .map((row) => asNumber(row[field]))
    .filter((value): value is number => value !== null);
  // No figures at all is "no data", which is different from a total of zero.
  if (values.length === 0) return null;
  switch (aggregation) {
    case 'sum':
      return round2(values.reduce((total, value) => total + value, 0));
    case 'avg':
      return round2(values.reduce((total, value) => total + value, 0) / values.length);
    case 'min':
      return Math.min(...values);
    case 'max':
      return Math.max(...values);
    default:
      return null;
  }
}

const measureLabel = (
  dataset: ReportDatasetSchema,
  measure: { field: string; aggregation: Aggregation },
) => {
  if (measure.field === COUNT_FIELD) return 'Number of records';
  if (measure.field === EMPLOYEE_FILTER) {
    return `Distinct ${(dataset.personLabel ?? 'Employee').toLowerCase()} count`;
  }
  const field = dataset.fields.find((f) => f.key === measure.field);
  const name = field?.label ?? measure.field;
  if (measure.aggregation === 'distinct') return `Distinct ${name.toLowerCase()} count`;
  const verb: Record<Exclude<Aggregation, 'distinct'>, string> = {
    count: 'Count',
    sum: 'Total',
    avg: 'Average',
    min: 'Lowest',
    max: 'Highest',
  };
  return `${verb[measure.aggregation]} ${name.toLowerCase()}`;
};

const cellText = (value: ReportValue): string | number | null => {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
};

/** Orders two cells; empty cells are the caller's concern (they always sort last). */
const compare = (a: ReportValue, b: ReportValue) => {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
};

const compareForSort = (a: ReportValue, b: ReportValue, direction: 'asc' | 'desc') => {
  // Empty cells go last whichever way the table is sorted, so they never lead the page.
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (direction === 'desc' ? -1 : 1) * compare(a, b);
};

function applyFilters(
  rows: ReportRow[],
  block: ReportBlock,
  fields: Map<string, ReportField>,
): ReportRow[] {
  const filters = (block.filters ?? []).filter((f) => f.values.length > 0);
  if (filters.length === 0) return rows;
  return rows.filter((row) =>
    filters.every((filter) => {
      if (filter.field === EMPLOYEE_FILTER) {
        return passes(row.employeeId, filter, 'category');
      }
      // Validated before the rows are read, so the field is always there.
      return passes(row[filter.field], filter, fields.get(filter.field)?.kind ?? 'category');
    }),
  );
}

/** The group a record falls in, or null when it has no date to place it by. */
function groupKey(row: ReportRow, group: ReportGrouping): string | null {
  const raw = row[group.field];
  if (!group.granularity) return String(cellText(raw) ?? 'Not set');
  return raw instanceof Date ? dateBucket(raw, group.granularity) : null;
}

const addTo = (groups: Map<string, ReportRow[]>, key: string, row: ReportRow) => {
  const bucket = groups.get(key);
  if (bucket) bucket.push(row);
  else groups.set(key, [row]);
};

/** In name or date order. Past the limit, dates keep the latest and names the first. */
function ordered<T extends { label: string }>(items: T[], isDate: boolean, limit: number) {
  const sorted = items.sort((a, b) => a.label.localeCompare(b.label));
  return isDate ? sorted.slice(-limit) : sorted.slice(0, limit);
}

function runPivot(
  dataset: ReportDatasetSchema,
  rows: ReportRow[],
  pivot: ReportPivot,
  truncated: boolean,
): PivotResult {
  const fields = fieldMap(dataset);
  const { rows: down, columns: across } = pivot;
  const values = pivotValues(pivot);
  // Several values sit side by side across the top; the one value of an ordinary summary doesn't.
  const valuesAreColumns = values.length > 1;
  const byEmployee = down.field === EMPLOYEE_FILTER;

  const downGroups = new Map<string, ReportRow[]>();
  const acrossGroups = new Map<string, ReportRow[]>();
  const counted: ReportRow[] = [];
  for (const row of rows) {
    const rowKey = byEmployee ? String(row.employeeId ?? '') : groupKey(row, down);
    const columnKey = across ? groupKey(row, across) : '';
    // Left out altogether, so the totals match what is on the page.
    if (rowKey === null || columnKey === null) continue;
    if (byEmployee && !rowKey) continue;
    counted.push(row);
    addTo(downGroups, rowKey, row);
    if (across) addTo(acrossGroups, columnKey, row);
  }

  const figure = (records: ReportRow[], value: ReportMeasureSpec = values[0]) => {
    if (records.length === 0) return null;
    return value.field === COUNT_FIELD
      ? records.length
      : aggregate(records, value.field, value.aggregation);
  };

  // Two employees can share a name, so those rows also say which is which.
  const people = byEmployee ? listEmployees(dataset, counted) : [];
  const sameName = (name: string) => people.filter((person) => person.name === name).length > 1;
  const names = new Map(
    people.map((person) => [
      person.id,
      sameName(person.name) && person.detail ? `${person.name} (${person.detail})` : person.name,
    ]),
  );

  const shownRows = ordered(
    [...downGroups].map(([key, records]) => ({
      label: byEmployee ? (names.get(key) ?? key) : key,
      records,
    })),
    !!down.granularity,
    MAX_PIVOT_ROWS,
  );
  const shownColumns = ordered(
    [...acrossGroups].map(([label, records]) => ({ label, records })),
    !!across?.granularity,
    MAX_PIVOT_COLUMNS,
  );

  const valueLabels = values.map((value) => measureLabel(dataset, value));

  return {
    type: 'PIVOT',
    dataset: dataset.key,
    rowLabel: byEmployee
      ? (dataset.personLabel ?? 'Employee')
      : (fields.get(down.field)?.label ?? down.field),
    columnLabel: across ? (fields.get(across.field)?.label ?? across.field) : null,
    valueLabel: valueLabels.join(', '),
    valueLabels,
    valuesAreColumns,
    columns: valuesAreColumns ? valueLabels : shownColumns.map((column) => column.label),
    rows: shownRows.map(({ label, records }) => ({
      label,
      values: valuesAreColumns
        ? values.map((value) => figure(records, value))
        : shownColumns.map((column) =>
            figure(
              records.filter(
                (record) => groupKey(record, across as ReportGrouping) === column.label,
              ),
            ),
          ),
      // Different things added together mean nothing, so a row of several values has no total.
      total: valuesAreColumns ? null : figure(records),
    })),
    totals: valuesAreColumns
      ? values.map((value) => figure(counted, value))
      : shownColumns.map((column) => figure(column.records)),
    total: valuesAreColumns ? null : figure(counted),
    cut: {
      rows: downGroups.size > shownRows.length,
      columns: acrossGroups.size > shownColumns.length,
    },
    truncated,
  };
}

export function runBlock(
  dataset: ReportDatasetSchema,
  rawRows: ReportRow[],
  block: ReportBlock,
  options: { page?: number; pageSize?: number; truncated: boolean },
): ReportResult {
  const fields = fieldMap(dataset);
  const rows = applyFilters(rawRows, block, fields);

  if (block.pivot) {
    return runPivot(dataset, rows, block.pivot, options.truncated);
  }

  if (!block.chartType) {
    // Table
    const columns = (block.columns ?? []).map((key) => fields.get(key) as ReportField);
    let ordered = rows;
    if (block.sort) {
      const { field, direction } = block.sort;
      ordered = [...rows].sort((a, b) => compareForSort(a[field], b[field], direction));
    }
    const pageSize = Math.min(options.pageSize ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const page = Math.max(options.page ?? 1, 1);
    const slice = ordered.slice((page - 1) * pageSize, page * pageSize);
    return {
      type: 'TABLE',
      dataset: dataset.key,
      columns: columns.map(({ key, label, kind }) => ({ key, label, kind })),
      rows: slice.map((row) =>
        Object.fromEntries(columns.map((c) => [c.key, cellText(row[c.key])])),
      ),
      total: ordered.length,
      page,
      pageSize,
      truncated: options.truncated,
    };
  }

  const chartType = block.chartType;

  if (chartType === 'SCATTER' && block.scatter) {
    const { x, y, label: labelField } = block.scatter;
    const points = rows
      .map((row) => ({
        label: labelField ? String(cellText(row[labelField]) ?? '') : null,
        x: asNumber(row[x]),
        y: asNumber(row[y]),
      }))
      .filter(
        (point): point is { label: string | null; x: number; y: number } =>
          point.x !== null && point.y !== null,
      )
      .slice(0, MAX_SCATTER_POINTS);
    return {
      type: 'CHART',
      dataset: dataset.key,
      chartType,
      groupBy: null,
      measures: [
        { key: x, label: fields.get(x)?.label ?? x },
        { key: y, label: fields.get(y)?.label ?? y },
      ],
      rows: [],
      points,
      truncated: options.truncated || rows.length > MAX_SCATTER_POINTS,
    };
  }

  if (chartType === 'KPI') {
    const measure = (block.measures ?? [])[0];
    const figure =
      measure.field === COUNT_FIELD
        ? rows.length
        : rows.length === 0
          ? null
          : aggregate(rows, measure.field, measure.aggregation);
    return {
      type: 'CHART',
      dataset: dataset.key,
      chartType,
      groupBy: null,
      measures: [
        {
          key:
            measure.field === COUNT_FIELD ? COUNT_FIELD : `${measure.aggregation}:${measure.field}`,
          label: measureLabel(dataset, measure),
        },
      ],
      rows: [{ group: 'All', values: [figure] }],
      truncated: options.truncated,
    };
  }

  const groupBy = block.groupBy as NonNullable<ReportBlock['groupBy']>;
  const measures = block.measures ?? [];
  const groupField = fields.get(groupBy.field) as ReportField;
  const granularity = groupBy.granularity ?? null;

  const groups = new Map<string, ReportRow[]>();
  for (const row of rows) {
    const raw = row[groupBy.field];
    // A record with no date can't be placed on a timeline, so it's left out of date groupings.
    if (granularity && !(raw instanceof Date)) continue;
    const key = granularity
      ? dateBucket(raw as Date, granularity)
      : String(cellText(raw) ?? 'Not set');
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }

  const result = [...groups.entries()].map(([group, groupRows]) => ({
    group,
    values: measures.map((m) =>
      m.field === COUNT_FIELD ? groupRows.length : aggregate(groupRows, m.field, m.aggregation),
    ),
  }));

  if (groupField.kind === 'date') {
    result.sort((a, b) => a.group.localeCompare(b.group));
  } else {
    // Biggest first reads best for bars and pies; ties fall back to the name.
    result.sort(
      (a, b) =>
        (b.values[0] ?? -Infinity) - (a.values[0] ?? -Infinity) || a.group.localeCompare(b.group),
    );
  }

  return {
    type: 'CHART',
    dataset: dataset.key,
    chartType,
    groupBy: { key: groupField.key, label: groupField.label, granularity },
    measures: measures.map((m) => ({
      key: m.field === COUNT_FIELD ? COUNT_FIELD : `${m.aggregation}:${m.field}`,
      label: measureLabel(dataset, m),
    })),
    rows: result,
    truncated: options.truncated,
  };
}
