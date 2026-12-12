/**
 * A report only names a dataset and fields from a service's catalog; that service's loaders
 * decide what is read, and the engine groups and totals the result in memory.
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

/** Everything about a dataset except how it is read, which is all the engine needs. */
export interface ReportDatasetSchema {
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
  /** What those people are called here, when "Employee" isn't it. */
  personLabel?: string;
  /**
   * The shared dimensions this dataset has, each with the field that carries it. A filter set
   * for a whole report on one of these reaches this dataset through that field. A dataset only
   * lists a dimension when its field really means the same thing as in the others (the same
   * departments, say): a field is never matched to another just because the names agree.
   */
  shared?: { dimension: string; field: string }[];
}

/** A dataset with its loader. `Db` is the service's own database client. */
export interface ReportDataset<Db> extends ReportDatasetSchema {
  load: (db: Db, tenantId: string, period: ReportPeriod) => Promise<ReportRow[]>;
}

/** Most rows one report block reads. Past this the block says it was cut short. */
export const REPORT_ROW_CAP = 50_000;

export const NOT_SET = 'Not set';
export const UNASSIGNED = 'Unassigned';

export const label = (value: string | null | undefined, fallback = NOT_SET) =>
  value && value.length > 0 ? value : fallback;

/** `FULL_TIME` -> `Full time`. */
export const humanizeEnum = (value: string | null | undefined) => {
  if (!value) return NOT_SET;
  const spaced = value.toLowerCase().replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** The period as a database date range, or undefined when no dates are chosen. */
export const dateRange = (period: ReportPeriod) =>
  period.from || period.to
    ? {
        ...(period.from ? { gte: period.from } : {}),
        ...(period.to ? { lte: period.to } : {}),
      }
    : undefined;
