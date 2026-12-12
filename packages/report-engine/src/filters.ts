import { ReportFieldKind, ReportValue } from './datasets';

/**
 * How a filter compares a record's field with the values it was given.
 *
 * Filters on a block always combine with AND: a record is kept only if every filter keeps it.
 * "Is any of" is the one place OR lives, among the values of a single filter.
 */
export const FILTER_OPS = ['in', 'notIn', 'eq', 'neq', 'contains', 'gt', 'lt', 'between'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

/** The operators that make sense for each kind of field, first being the usual one. */
export const FILTER_OPS_BY_KIND: Record<ReportFieldKind, readonly FilterOp[]> = {
  category: ['in', 'notIn'],
  text: ['contains', 'eq', 'neq'],
  number: ['eq', 'neq', 'gt', 'lt', 'between'],
  date: ['between', 'gt', 'lt'],
};

export const operatorsFor = (kind: ReportFieldKind) => FILTER_OPS_BY_KIND[kind];

export interface FilterSpec {
  field: string;
  /** "Is any of" when not given, which is all a filter used to be. */
  op?: FilterOp;
  values: string[];
}

export const opOf = (filter: FilterSpec): FilterOp => filter.op ?? 'in';

/** How many values an operator takes. Zero means "any number", for the pick-from-a-list ones. */
const VALUE_COUNT: Record<FilterOp, number> = {
  in: 0,
  notIn: 0,
  eq: 1,
  neq: 1,
  contains: 1,
  gt: 1,
  lt: 1,
  between: 2,
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const isNumber = (value: string) => value.trim() !== '' && Number.isFinite(Number(value));

/**
 * What is wrong with a filter's operator and values for a field of this kind, or null. A filter
 * with no values yet is not wrong: it simply isn't narrowing anything.
 */
export function filterProblem(
  filter: FilterSpec,
  kind: ReportFieldKind,
  label: string,
): string | null {
  const op = opOf(filter);
  if (!operatorsFor(kind).includes(op)) {
    return `"${label}" can't be filtered that way.`;
  }
  const { values } = filter;
  if (values.length === 0) return null;

  const wanted = VALUE_COUNT[op];
  if (wanted > 0 && values.length !== wanted) {
    return op === 'between'
      ? `"${label}" needs a start and an end.`
      : `"${label}" needs one value to compare with.`;
  }
  if (kind === 'number' && !values.every(isNumber)) return `"${label}" needs numbers.`;
  if (kind === 'date' && !values.every(isDay)) return `"${label}" needs dates.`;
  if (op === 'between') {
    const [from, to] = kind === 'number' ? values.map(Number) : values;
    if (from > to) return `The start of "${label}" is after its end.`;
  }
  return null;
}

/** The day a date falls on, as the same text a date filter is given. */
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** Whether a record's value passes one filter. A filter with no values keeps everything. */
export function passes(value: ReportValue, filter: FilterSpec, kind: ReportFieldKind): boolean {
  const { values } = filter;
  if (values.length === 0) return true;
  const op = opOf(filter);

  if (kind === 'category') {
    const found = values.includes(String(value ?? ''));
    return op === 'notIn' ? !found : found;
  }

  if (kind === 'text') {
    const text = String(value ?? '').toLowerCase();
    const wanted = values[0].toLowerCase();
    if (op === 'contains') return text.includes(wanted);
    return op === 'neq' ? text !== wanted : text === wanted;
  }

  if (kind === 'number') {
    const n = typeof value === 'number' ? value : null;
    // A record with nothing here is "not equal" to anything, and in no range.
    if (n === null) return op === 'neq';
    const [a, b] = values.map(Number);
    switch (op) {
      case 'eq':
        return n === a;
      case 'neq':
        return n !== a;
      case 'gt':
        return n > a;
      case 'lt':
        return n < a;
      default:
        return n >= a && n <= b;
    }
  }

  // Dates compare by the day, so a time of day never decides.
  if (!(value instanceof Date)) return false;
  const day = dayOf(value);
  switch (op) {
    case 'gt':
      return day > values[0];
    case 'lt':
      return day < values[0];
    default:
      return day >= values[0] && day <= values[1];
  }
}
