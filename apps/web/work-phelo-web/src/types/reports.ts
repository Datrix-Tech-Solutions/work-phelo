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
  | 'SCATTER';

export type Aggregation = 'count' | 'sum' | 'avg' | 'min' | 'max';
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

export interface ReportCatalogField {
  key: string;
  label: string;
  kind: ReportFieldKind;
}

/** The module a dataset's records come from, and so which service runs it. */
export type ReportModule = 'hr' | 'marketing';

export interface ReportCatalogDataset {
  key: string;
  label: string;
  description: string;
  dateField: string;
  /** Records belong to employees. Not sent by an API that can't filter on them. */
  byEmployee?: boolean;
  /** What those people are called here, when "Employee" isn't it. */
  personLabel?: string;
  /** Added when the modules' catalogs are put together. */
  module?: ReportModule;
  /** Whether its service can make pivot tables. */
  pivot?: boolean;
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

/** Keeps only the records whose category field holds one of these values. */
export interface ReportFilter {
  field: string;
  values: string[];
}

/** A table summed up by one thing down the side and, optionally, another across the top. */
export interface ReportPivot {
  rows: { field: string; granularity?: Granularity };
  columns?: { field: string; granularity?: Granularity };
  value: ReportMeasure;
}

export interface ReportBlock {
  dataset: string;
  title?: string;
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
  type: ReportType;
  period: ReportPeriod;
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
  columns: string[];
  rows: { label: string; values: (number | null)[]; total: number | null }[];
  totals: (number | null)[];
  total: number | null;
  cut: { rows: boolean; columns: boolean };
  truncated: boolean;
}

export type ReportResult = TableResult | ChartResult | PivotResult;

export interface SavedReportSummary {
  id: string;
  name: string;
  description: string | null;
  type: ReportType;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedReport extends SavedReportSummary {
  definition: { period: ReportPeriod | null; blocks: ReportBlock[] };
}
