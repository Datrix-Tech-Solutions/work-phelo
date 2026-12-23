/** Mirrors the HR report builder API (hr-service `src/reports`). */

export type ReportType = 'TABLE' | 'CHART';

export type ChartType =
  | 'BAR'
  | 'BAR_HORIZONTAL'
  | 'BAR_STACKED'
  | 'LINE'
  | 'AREA'
  | 'PIE'
  | 'DONUT'
  | 'SCATTER'
  | 'KPI'
  | 'COMBO';

/** `distinct` counts how many different values there are, once each. */
export type Aggregation = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'distinct';
export type Granularity = 'day' | 'month' | 'quarter' | 'year';
export type ReportFieldKind = 'category' | 'date' | 'number' | 'text';

/** The key a measure uses for "count of records". */
export const COUNT_FIELD = '__count';

/** The filter key for picking particular employees. Its values are employee ids. */
export const EMPLOYEE_FILTER = '__employee';

export interface ReportEmployee {
  id: string;
  name: string;
  detail: string | null;
}

/**
 * How a filter compares a field with its values. Filters always combine with AND; "is any of" is
 * where OR lives, among one filter's values.
 */
export type ReportFilterOp = 'in' | 'notIn' | 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'between';

export interface ReportCatalogField {
  key: string;
  label: string;
  kind: ReportFieldKind;
  /** What a filter on this field can say. Not sent by a service that only filters by list. */
  operators?: ReportFilterOp[];
  /** What it can be worked out as when it is made a value. Not sent by an older service. */
  aggregations?: Aggregation[];
}

/** The module a dataset's records come from, and so which service runs it. */
export type ReportModule = 'hr' | 'marketing' | 'accounting';

export interface ReportCatalogDataset {
  key: string;
  label: string;
  description: string;
  dateField: string;
  /** Records belong to employees. Not sent by an API that can't filter on them. */
  byEmployee?: boolean;
  /** The field holding that person's name: listable, but counting names is not counting people. */
  personField?: string;
  /** What those people are called here, when "Employee" isn't it. */
  personLabel?: string;
  /** Added when the modules' catalogs are put together. */
  module?: ReportModule;
  /** Whether its service can make pivot tables. */
  pivot?: boolean;
  /** Shared dimensions this data has, and the field carrying each. See `ReportLevelFilter`. */
  shared?: { dimension: string; field: string }[];
  fields: ReportCatalogField[];
}

export interface ReportCatalog {
  datasets: ReportCatalogDataset[];
  chartTypes: ChartType[];
  aggregations: Aggregation[];
  granularities: Granularity[];
  maxChartMeasures: number;
  maxBlocksPerReport: number;
  /** Not sent by an API that can't make pivot tables. */
  pivot?: boolean;
}

export interface ReportMeasure {
  field: string;
  aggregation: Aggregation;
}

/**
 * Keeps only the records whose field passes. "Is any of" the values when `op` isn't given;
 * a range takes a start and an end, and the other comparisons one value.
 */
export interface ReportFilter {
  field: string;
  op?: ReportFilterOp;
  values: string[];
}

/**
 * A filter for the whole report. It names a shared dimension (such as department) rather than a
 * field, and reaches only the analyses whose data has that dimension.
 */
export interface ReportLevelFilter {
  dimension: string;
  op?: 'in' | 'notIn';
  values: string[];
}

/** A table summed up by one thing down the side and, optionally, another across the top. */
export interface ReportPivot {
  rows: { field: string; granularity?: Granularity };
  columns?: { field: string; granularity?: Granularity };
  /** One value, as summaries were first saved. Newer ones use `values`. */
  value?: ReportMeasure;
  /** Several values go side by side, so there can't also be columns. */
  values?: ReportMeasure[];
}

/** How wide an analysis sits on the canvas, in places. */
export type LayoutPlaces = 1 | 1.5 | 2;
/** How tall a chart is drawn, in pixels. */
export type LayoutHeight = 240 | 360 | 480;
export type NumberFormat = 'full' | 'compact';

export interface ReportBlock {
  /** Names the analysis within its report, so it can be edited, moved and copied on its own. */
  id?: string;
  dataset: string;
  title?: string;
  /** How it is drawn. Never part of what is asked of the server. */
  layout?: { places?: LayoutPlaces; height?: LayoutHeight };
  /** How it looks. Never part of what is asked of the server. */
  display?: { numberFormat?: NumberFormat };
  // Table
  columns?: string[];
  sort?: { field: string; direction: 'asc' | 'desc' };
  pivot?: ReportPivot;
  // Chart
  chartType?: ChartType;
  groupBy?: { field: string; granularity?: Granularity };
  measures?: ReportMeasure[];
  scatter?: { x: string; y: string; label?: string };
  // Any block
  filters?: ReportFilter[];
}

export interface ReportPeriod {
  from?: string;
  to?: string;
}

/** A report as the builder holds it, and as it is saved. */
export interface ReportSpec {
  period: ReportPeriod;
  /** Filters for the whole report, on top of each analysis's own. */
  filters?: ReportLevelFilter[];
  blocks: ReportBlock[];
}

export interface TableResult {
  type: 'TABLE';
  dataset: string;
  columns: { key: string; label: string; kind: string }[];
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
  groupBy: { key: string; label: string; granularity: Granularity | null } | null;
  measures: { key: string; label: string }[];
  rows: { group: string; values: (number | null)[] }[];
  points?: { label: string | null; x: number; y: number }[];
  truncated: boolean;
}

export interface PivotResult {
  type: 'PIVOT';
  dataset: string;
  rowLabel: string;
  columnLabel: string | null;
  valueLabel: string;
  /** One for each value, in order. Absent from an older service, which has one value. */
  valueLabels?: string[];
  /** With several values they are the columns, and a row has no total. */
  valuesAreColumns?: boolean;
  columns: string[];
  rows: { label: string; values: (number | null)[]; total: number | null }[];
  totals: (number | null)[];
  total: number | null;
  cut: { rows: boolean; columns: boolean };
  truncated: boolean;
}

export type ReportResult = TableResult | ChartResult | PivotResult;

/**
 * Where a saved report is kept. Reports are kept by the platform; ones saved before that were
 * kept by HR, and are still listed, opened and deleted from there until they are saved again.
 */
export type SavedReportSource = 'platform' | 'hr';

/** PRIVATE: only the author sees it, admins included. EVERYONE: anyone who can open Analytics. */
export type ReportVisibility = 'PRIVATE' | 'EVERYONE';

export interface SavedReportSummary {
  id: string;
  /** Reports kept the old way (by HR) have none: they have always been seen by everyone. */
  visibility?: ReportVisibility;
  /** Set when the reports are listed; a report fetched on its own doesn't say. */
  source?: SavedReportSource;
  name: string;
  description: string | null;
  type: ReportType;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedReport extends SavedReportSummary {
  definition: {
    period: ReportPeriod | null;
    filters?: ReportLevelFilter[];
    blocks: ReportBlock[];
  };
}
