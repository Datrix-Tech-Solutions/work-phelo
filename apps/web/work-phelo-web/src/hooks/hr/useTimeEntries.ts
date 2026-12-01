import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { TimeEntry, TimeTotal } from '@/types/timesheet';

export interface TimeEntryFilters {
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  to?: string;
  programmeId?: string;
  employeeId?: string;
  /** Only this many, the most recently added first. */
  latest?: number;
}

const NO_ENTRIES: TimeEntry[] = [];
const NO_TOTALS: TimeTotal[] = [];

/** The entries asked for, of those you may see. Saving time refreshes them. */
export function useTimeEntries(filters: TimeEntryFilters, enabled = true) {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const query = useQuery({
    enabled: enabled && !!tenantId,
    queryKey: ['timesheet', tenantId, 'entries', filters],
    queryFn: async () =>
      (await api.get<TimeEntry[]>('/hr/timesheet/entries', { params: filters })).data,
  });
  return { entries: query.data ?? NO_ENTRIES, isLoading: query.isLoading };
}

/** All the time you may see, added up on the server. */
export function useTimeTotals() {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const query = useQuery({
    enabled: !!tenantId,
    queryKey: ['timesheet', tenantId, 'entries', 'totals'],
    queryFn: async () => (await api.get<TimeTotal[]>('/hr/timesheet/entries/totals')).data,
  });
  return { totals: query.data ?? NO_TOTALS, isLoading: query.isLoading };
}
