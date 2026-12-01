import type { Programme, TimeTotal } from '@/types/timesheet';

/** The activities of a programme: those added to it, and any time was logged against. */
export function programmeActivities(
  programme: Programme,
  time: Pick<TimeTotal, 'activity'>[] = [],
): string[] {
  const seen = new Set<string>();
  return [...(programme.activities ?? []), ...time.map((t) => t.activity)].filter((name) => {
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whether an activity has been marked as done. Names differing only in case are one. */
export function isActivityDone(programme: Programme, name: string): boolean {
  const key = name.trim().toLowerCase();
  return !!programme.completedActivities?.some((a) => a.toLowerCase() === key);
}
