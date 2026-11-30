import { formatHoursMinutes } from '@/lib/taskTime';

/** A local date as YYYY-MM-DD. */
export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Minutes after midnight for an HH:mm time. */
export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** The HH:mm time for minutes after midnight. */
export function toTime(minutes: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

interface TimeRange {
  startTime: string;
  endTime: string;
}

export function isEndBeforeStart({ startTime, endTime }: TimeRange): boolean {
  return !!startTime && !!endTime && toMinutes(endTime) < toMinutes(startTime);
}

/** Minutes between the start and end; 0 until both are in and in order. */
export function workedMinutes(range: TimeRange): number {
  if (!range.startTime || !range.endTime || isEndBeforeStart(range)) return 0;
  return toMinutes(range.endTime) - toMinutes(range.startTime);
}

export function timesOverlap(a: TimeRange, b: TimeRange): boolean {
  return (
    toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime)
  );
}

export function totalMinutes(ranges: TimeRange[]): number {
  return ranges.reduce((sum, range) => sum + workedMinutes(range), 0);
}

/** "2h 30m", or a dash when there is no time. */
export function formatWorked(minutes: number): string {
  return minutes > 0 ? formatHoursMinutes(minutes * 60000) : '–';
}

export function formatMoney(amount: number, currency = 'GHS'): string {
  const value = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${value}`;
}
