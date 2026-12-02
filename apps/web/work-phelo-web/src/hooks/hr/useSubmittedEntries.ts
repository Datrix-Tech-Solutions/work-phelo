import { useMemo } from 'react';
import type { TimeEntry } from '@/types/timesheet';

export type SubmittedState = 'pending' | 'approved';

/**
 * Which of these entries can't be changed, by id: those waiting for approval and those approved.
 * Rejected time is open again, so it isn't among them. The server decides, and enforces it too.
 */
export function useSubmittedEntries(entries: TimeEntry[]): Map<string, SubmittedState> {
  return useMemo(
    () =>
      new Map(
        entries.flatMap((e) =>
          e.approval ? [[e.id, e.approval === 'APPROVED' ? 'approved' : 'pending'] as const] : [],
        ),
      ),
    [entries],
  );
}
