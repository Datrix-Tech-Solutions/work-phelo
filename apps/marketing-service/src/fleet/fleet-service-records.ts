import { DOCUMENT_WARNING_DAYS } from './vehicle-documents';

const DAY_MS = 86_400_000;

export const INTERVAL_UNITS = ['DAYS', 'WEEKS', 'MONTHS'] as const;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];

/** The longest interval worth scheduling, per unit (about five years). */
export const MAX_INTERVAL: Record<IntervalUnit, number> = {
  DAYS: 1825,
  WEEKS: 260,
  MONTHS: 60,
};

export type MaintenanceState = 'OK' | 'DUE_SOON' | 'OVERDUE';

export interface MaintenanceSchedule {
  intervalValue: number | null;
  intervalUnit: IntervalUnit | null;
  /** YYYY-MM-DD of the latest MAINTENANCE record, if any. */
  lastServiceDate: string | null;
  /** YYYY-MM-DD the next service falls due; null with no interval or no service on record. */
  nextDueDate: string | null;
  /** Negative once overdue. */
  daysLeft: number | null;
  /** Null when there is nothing to judge (no interval, or no service recorded yet). */
  state: MaintenanceState | null;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** Adds calendar months in UTC, clamping to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

/** Adds an interval of days, weeks or calendar months (UTC). */
export function addInterval(
  date: Date,
  value: number,
  unit: IntervalUnit,
): Date {
  if (unit === 'MONTHS') return addMonths(date, value);
  const days = unit === 'WEEKS' ? value * 7 : value;
  return new Date(date.getTime() + days * DAY_MS);
}

/**
 * The next service is due one interval after the latest maintenance service. Repairs do not
 * reset it. A vehicle with no interval, or no service on record yet, is never flagged, which
 * keeps existing vehicles unaffected until someone sets a schedule and logs a service.
 * It is due on that date and overdue from the next day, like the vehicle documents.
 */
export function maintenanceSchedule(
  intervalValue: number | null | undefined,
  intervalUnit: IntervalUnit | null | undefined,
  lastServiceDate: Date | null | undefined,
  now: Date = new Date(),
): MaintenanceSchedule {
  const interval = intervalValue ?? null;
  const unit = interval ? (intervalUnit ?? null) : null;
  const last = lastServiceDate ?? null;
  const base = {
    intervalValue: interval,
    intervalUnit: unit,
    lastServiceDate: last ? day(last) : null,
  };
  if (!interval || !unit || !last) {
    return { ...base, nextDueDate: null, daysLeft: null, state: null };
  }
  const due = addInterval(last, interval, unit);
  const daysLeft = Math.round(
    (Date.parse(day(due)) - Date.parse(day(now))) / DAY_MS,
  );
  const state: MaintenanceState =
    daysLeft < 0
      ? 'OVERDUE'
      : daysLeft <= DOCUMENT_WARNING_DAYS
        ? 'DUE_SOON'
        : 'OK';
  return { ...base, nextDueDate: day(due), daysLeft, state };
}

export interface ServiceTotals {
  maintenanceCount: number;
  maintenanceCost: number;
  repairCount: number;
  repairCost: number;
  totalCost: number;
}

const cents = (value: number) => Math.round(value * 100) / 100;

/** Counts and costs per kind, rounded to cents. */
export function serviceTotals(
  groups: Array<{
    kind: 'MAINTENANCE' | 'REPAIR';
    count: number;
    cost: number;
  }>,
): ServiceTotals {
  const of = (kind: 'MAINTENANCE' | 'REPAIR') =>
    groups
      .filter((group) => group.kind === kind)
      .reduce(
        (sum, group) => ({
          count: sum.count + group.count,
          cost: sum.cost + group.cost,
        }),
        { count: 0, cost: 0 },
      );
  const maintenance = of('MAINTENANCE');
  const repair = of('REPAIR');
  return {
    maintenanceCount: maintenance.count,
    maintenanceCost: cents(maintenance.cost),
    repairCount: repair.count,
    repairCost: cents(repair.cost),
    totalCost: cents(maintenance.cost + repair.cost),
  };
}
