import { getDaysOfMonth } from '@/components/molecules/hr/scheduling/WeekSelector';
import { toDateKey } from '@/lib/timesheetTime';

/** The locked days, YYYY-MM-DD, of each employee. */
export type LockedDays = Record<string, string[]>;

/** The days a column or period covers: a day itself, or every day of a YYYY-MM month. */
function daysOf(key: string): string[] {
  if (key.length !== 7) return [key];
  return getDaysOfMonth(new Date(`${key}-01T00:00:00`)).map(toDateKey);
}

/** The days that can be locked: those up to today, so later ones stay open for logging. */
export function lockableDays(keys: string[]): string[] {
  const today = toDateKey(new Date());
  return keys.flatMap(daysOf).filter((day) => day <= today);
}

export function isDayLocked(locked: LockedDays, employeeId: string, day: string): boolean {
  return !!locked[employeeId]?.includes(day);
}

/** Whether everything that can be locked in these days or months is, for every one of the people. */
export function isLocked(locked: LockedDays, employeeIds: string[], keys: string[]): boolean {
  const days = lockableDays(keys);
  return (
    days.length > 0 &&
    employeeIds.length > 0 &&
    employeeIds.every((id) => days.every((day) => isDayLocked(locked, id, day)))
  );
}
