import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { ApprovalDecision, ApprovalFrequency, TimeApproval } from '@/types/timesheet';

const BASE = '/hr/timesheet/approvals';
const NO_APPROVALS: TimeApproval[] = [];

type ServerFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
const FREQUENCIES: Record<ServerFrequency, ApprovalFrequency> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};
const SERVER_FREQUENCIES: Record<ApprovalFrequency, ServerFrequency> = {
  Daily: 'DAILY',
  Weekly: 'WEEKLY',
  Monthly: 'MONTHLY',
};

interface ServerSubmission {
  id: string;
  employeeId: string;
  name: string;
  frequency: ServerFrequency;
  from: string;
  to: string;
  minutes: number;
  submittedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedAt: string | null;
  reason: string | null;
}

const DECISIONS: Record<string, ApprovalDecision> = {
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const toApproval = (s: ServerSubmission): TimeApproval => ({
  id: s.id,
  employeeId: s.employeeId,
  name: s.name,
  frequency: FREQUENCIES[s.frequency],
  from: s.from,
  to: s.to,
  pendingMinutes: s.minutes,
  submittedAt: s.submittedAt,
  decision: DECISIONS[s.status],
  decidedAt: s.decidedAt ?? undefined,
  reason: s.reason ?? undefined,
});

function useTenantId() {
  return useAuthStore((s) => s.user?.tenantId) ?? '';
}

/**
 * Submitted time you may see: everyone's with the approvals permission, otherwise your own.
 * `mine` limits it to your own either way.
 */
export function useTimeApprovals(options: { mine?: boolean; enabled?: boolean } = {}) {
  const tenantId = useTenantId();
  const { mine, enabled = true } = options;
  const query = useQuery({
    enabled: enabled && !!tenantId,
    queryKey: ['timesheet', tenantId, 'approvals', 'list', { mine: !!mine }],
    queryFn: async () =>
      (
        await api.get<ServerSubmission[]>(BASE, { params: mine ? { mine: true } : undefined })
      ).data.map(toApproval),
  });
  return { approvals: query.data ?? NO_APPROVALS, isLoading: query.isLoading };
}

/** How often time is submitted; weekly until someone sets it. */
export function useApprovalFrequency() {
  const tenantId = useTenantId();
  const query = useQuery({
    enabled: !!tenantId,
    queryKey: ['timesheet', tenantId, 'approvals', 'settings'],
    queryFn: async () =>
      FREQUENCIES[
        (await api.get<{ frequency: ServerFrequency }>(`${BASE}/settings`)).data.frequency
      ],
  });
  return { frequency: query.data ?? ('Weekly' as ApprovalFrequency), isLoading: query.isLoading };
}

/** Everything the approvals touch: the lists, and the entries whose state they change. */
function useRefreshTime() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return () => queryClient.invalidateQueries({ queryKey: ['timesheet', tenantId] });
}

export function useSetApprovalFrequency() {
  const refresh = useRefreshTime();
  return useMutation({
    mutationFn: async (frequency: ApprovalFrequency) =>
      api.put(`${BASE}/settings`, { frequency: SERVER_FREQUENCIES[frequency] }),
    onSettled: refresh,
  });
}

/** Submits your own unsubmitted time from these dates on, whole periods at a time. */
export function useSubmitTime() {
  const refresh = useRefreshTime();
  return useMutation({
    mutationFn: async (range: { from: string; to: string }) => api.post(`${BASE}/submit`, range),
    onSettled: refresh,
  });
}

export function useDecideApproval() {
  const refresh = useRefreshTime();
  return useMutation({
    mutationFn: async ({
      id,
      decision,
      reason,
    }: {
      id: string;
      decision: ApprovalDecision;
      /** Why it is rejected; asked of a rejection only. */
      reason?: string;
    }) =>
      decision === 'Approved'
        ? api.post(`${BASE}/${id}/approve`)
        : api.post(`${BASE}/${id}/reject`, { reason }),
    onSettled: refresh,
  });
}
