/**
 * Accrued leave: instead of the whole year's days being available on 1 January, the allowance is
 * earned a month at a time, `daysAllowed / 12` per completed month, rounded down to whole days.
 *
 * - Only completed months count: in March, January and February have been earned.
 * - Someone hired this year earns from their hire month, so months before it do not count.
 * - A year that has ended is fully earned (for the months the employee was there); a year that
 *   has not started has earned nothing.
 */

const MONTHS_IN_YEAR = 12;

export interface AccrualInput {
  /** The year's allowance for this leave type. */
  daysAllowed: number;
  /** The balance year being checked. */
  year: number;
  /** The employee's hire date; months before it do not accrue. */
  hireDate: Date;
  /** Defaults to now. Month boundaries are read in UTC. */
  today?: Date;
}

/** Whole months earned so far in `year`, from the hire month (or January) onwards. */
export function accruedMonths({
  year,
  hireDate,
  today = new Date(),
}: Omit<AccrualInput, 'daysAllowed'>): number {
  const hireYear = hireDate.getUTCFullYear();
  if (hireYear > year) return 0;
  // 1-based month the employee starts accruing in.
  const startMonth = hireYear === year ? hireDate.getUTCMonth() + 1 : 1;
  const currentYear = today.getUTCFullYear();
  if (year > currentYear) return 0;
  if (year < currentYear) return MONTHS_IN_YEAR - startMonth + 1;
  const currentMonth = today.getUTCMonth() + 1;
  return Math.max(0, currentMonth - startMonth);
}

/** Days earned so far in `year`: `daysAllowed x completed months / 12`, rounded down. */
export function accruedDaysToDate(input: AccrualInput): number {
  const months = accruedMonths(input);
  return Math.floor((input.daysAllowed * months) / MONTHS_IN_YEAR);
}

/** What can still be taken: what has been earned, less what is already used or pending. */
export function availableAccruedDays(
  balance: { usedDays: number; pendingDays: number },
  accrued: number,
): number {
  return Math.max(0, accrued - balance.usedDays - balance.pendingDays);
}
