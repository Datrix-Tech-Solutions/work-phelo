import type { Programme, TimeEntry } from '@/types/timesheet';

/** The activities of a programme: those added to it, and any an entry was logged against. */
export function programmeActivities(programme: Programme, entries: TimeEntry[]): string[] {
  const seen = new Set<string>();
  return [...(programme.activities ?? []), ...entries.map((e) => e.activity)].filter((name) => {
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
