import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { ProjectReportRow, UserReport } from '@/types/timesheet';

const NO_USERS: UserReport = { projects: [], people: [] };
const NO_PROJECTS: ProjectReportRow[] = [];

interface Range {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
}

/** Approved hours of each person by project. The server leaves out cost you may not see. */
export function useUserReport(range: Range, enabled = true) {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const query = useQuery({
    enabled: enabled && !!tenantId && !!range.from && !!range.to && range.from <= range.to,
    queryKey: ['timesheet', tenantId, 'reports', 'by-user', range],
    queryFn: async () =>
      (await api.get<UserReport>('/hr/timesheet/reports/by-user', { params: range })).data,
  });
  return { report: query.data ?? NO_USERS, isLoading: query.isLoading };
}

/** Approved hours of each project. The server leaves out cost you may not see. */
export function useProjectReport(range: Range, enabled = true) {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const query = useQuery({
    enabled: enabled && !!tenantId && !!range.from && !!range.to && range.from <= range.to,
    queryKey: ['timesheet', tenantId, 'reports', 'by-project', range],
    queryFn: async () =>
      (await api.get<ProjectReportRow[]>('/hr/timesheet/reports/by-project', { params: range }))
        .data,
  });
  return { rows: query.data ?? NO_PROJECTS, isLoading: query.isLoading };
}
