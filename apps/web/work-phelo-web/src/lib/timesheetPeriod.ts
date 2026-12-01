import {
  addDays,
  formatWeekRange,
  getDaysOfMonth,
  getSundayOf,
  WEEKDAYS,
} from '@/components/molecules/hr/scheduling/WeekSelector';
import { toDateKey } from '@/lib/timesheetTime';

export type TimesheetScope = 'me' | 'organization';

export const TIMESHEET_SCOPES: { value: TimesheetScope; label: string }[] = [
  { value: 'me', label: 'Me' },
  { value: 'organization', label: 'Organization' },
];

export type TimesheetView = 'daily' | 'weekly' | 'monthly' | 'yearly';

export const TIMESHEET_VIEWS: { value: TimesheetView; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export const TIMESHEET_PERIOD_UNIT = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
} as const;

export const TIMESHEET_PERIOD_LABEL = {
  daily: 'Day',
  weekly: 'Week',
  monthly: 'Month',
  yearly: 'Year',
} as const;

export interface TimesheetColumn {
  /** YYYY-MM-DD for a day, YYYY-MM for a month: what the dates it covers start with. */
  key: string;
  label: string;
  /** The column that holds today. */
  isCurrent: boolean;
}

/** The date `step` periods away. Months and years land on the 1st, so short months aren't skipped. */
export function shiftTimesheetDate(view: TimesheetView, date: Date, step: 1 | -1): Date {
  if (view === 'daily') return addDays(date, step);
  if (view === 'weekly') return addDays(date, step * 7);
  if (view === 'monthly') return new Date(date.getFullYear(), date.getMonth() + step, 1);
  return new Date(date.getFullYear() + step, 0, 1);
}

export function formatTimesheetPeriod(view: TimesheetView, date: Date): string {
  if (view === 'weekly') return formatWeekRange(getSundayOf(date), 6);
  if (view === 'yearly') return String(date.getFullYear());
  return date.toLocaleDateString(
    'en-US',
    view === 'daily'
      ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
      : { month: 'long', year: 'numeric' },
  );
}

/** The first and last day the columns cover. */
export function periodRange(columns: TimesheetColumn[]): { from: string; to: string } {
  const first = columns[0].key;
  const last = columns[columns.length - 1].key;
  // A month's column covers it from its first day to its last.
  const [year, month] = last.split('-').map(Number);
  return {
    from: first.length === 7 ? `${first}-01` : first,
    to: last.length === 7 ? toDateKey(new Date(year, month, 0)) : last,
  };
}

/** One column per day of the period, or per month for the yearly view. */
export function getTimesheetColumns(view: TimesheetView, date: Date): TimesheetColumn[] {
  const today = new Date();

  if (view === 'yearly') {
    return Array.from({ length: 12 }, (_, month) => {
      const start = new Date(date.getFullYear(), month, 1);
      return {
        key: toDateKey(start).slice(0, 7),
        label: start.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
        isCurrent: month === today.getMonth() && date.getFullYear() === today.getFullYear(),
      };
    });
  }

  let days = [date];
  if (view === 'weekly') {
    const sunday = getSundayOf(date);
    days = Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
  } else if (view === 'monthly') {
    days = getDaysOfMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  }

  return days.map((day) => ({
    key: toDateKey(day),
    label: `${WEEKDAYS[day.getDay()].label} ${day.getDate()}`,
    isCurrent: day.toDateString() === today.toDateString(),
  }));
}
