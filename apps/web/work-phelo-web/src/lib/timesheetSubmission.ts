import { addDays, getSundayOf } from '@/components/molecules/hr/scheduling/WeekSelector';
import { formatDate, formatDateRange } from '@/lib/formatters';
import { toDateKey, totalMinutes } from '@/lib/timesheetTime';
import type { ApprovalFrequency, TimeEntry } from '@/types/timesheet';

export interface TimePeriod {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
}

/** Time of one period that goes for approval together. */
export interface TimeBundle extends TimePeriod {
  minutes: number;
}

/** The day, week (from Sunday) or month holding a date, going by how often time is submitted. */
export function submissionPeriod(frequency: ApprovalFrequency, day: string): TimePeriod {
  if (frequency === 'Daily') return { from: day, to: day };
  const date = new Date(`${day}T00:00:00`);
  if (frequency === 'Weekly') {
    const sunday = getSundayOf(date);
    return { from: toDateKey(sunday), to: toDateKey(addDays(sunday, 6)) };
  }
  const year = date.getFullYear();
  const month = date.getMonth();
  return {
    from: toDateKey(new Date(year, month, 1)),
    to: toDateKey(new Date(year, month + 1, 0)),
  };
}

/** One bundle per period, earliest first, of the entries not submitted yet. */
export function bundleTime(entries: TimeEntry[], frequency: ApprovalFrequency): TimeBundle[] {
  const periods = new Map<string, TimeEntry[]>();
  for (const entry of entries) {
    if (entry.approval) continue;
    const { from } = submissionPeriod(frequency, entry.date);
    periods.set(from, [...(periods.get(from) ?? []), entry]);
  }
  return [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([from, bundled]) => ({
      ...submissionPeriod(frequency, from),
      minutes: totalMinutes(bundled),
    }));
}

/** "01 Dec 2026", or both ends of a longer period. */
export function formatTimePeriod({ from, to }: TimePeriod): string {
  // Midday, so the date doesn't shift with the time zone.
  const start = `${from}T12:00:00`;
  return from === to ? formatDate(start) : formatDateRange(start, `${to}T12:00:00`);
}
