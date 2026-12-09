import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  LeaveType,
  LeaveRequest,
  LeaveBalance,
  CreateLeaveTypeDto,
  CreateLeaveRequestDto,
  CreateOnBehalfLeaveRequestDto,
} from '@/types/hr';

// ─── Query Key Factory ────────────────────────────────────────────────────────

export const leaveKeys = {
  all: ['leave'] as const,
  types: (tenantSlug: string) => ['leave', 'types', tenantSlug] as const,
  requestsBase: () => ['leave', 'requests'] as const,
  requests: (status?: string) => ['leave', 'requests', status ?? 'all'] as const,
  myRequests: () => ['leave', 'requests', 'my'] as const,
  companyRequests: (status?: string) => ['leave', 'requests', 'company', status ?? 'all'] as const,
  onLeaveToday: () => ['leave', 'requests', 'on-leave-today'] as const,
  balances: (employeeId?: string) => ['leave', 'balances', employeeId ?? 'me'] as const,
};

// ─── Raw backend shapes ──────────────────────────────────────────────────────

interface RawBalance {
  leaveTypeId: string;
  leaveType?: { name: string; isAccrued?: boolean };
  totalDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
  /** What can be taken now; for accrued leave, what has been earned so far less used and pending. */
  availableDays?: number;
  accruedDays?: number;
}

interface RawLeaveRequest {
  id: string;
  employeeId: string;
  employee?: { firstName: string; lastName: string; avatarUrl?: string };
  leaveTypeId: string;
  leaveType?: { name: string; isPaid: boolean };
  startDate: string;
  endDate: string;
  totalDays: number;
  reason?: string;
  documentationUrl?: string;
  status: string;
  approvedBy?: string;
  rejectedBy?: string;
  approvedByName?: string | null;
  rejectedByName?: string | null;
  revokedByName?: string | null;
  approvedAt?: string;
  rejectedAt?: string;
  rejectionNote?: string;
  revokedAt?: string;
  revocationNote?: string;
  originalEndDate?: string;
  originalTotalDays?: number;
  createdAt: string;
  updatedAt?: string;
  coverageEmployee?: { id: string; firstName: string; lastName: string };
}

interface RawCreateLeaveRequestResponse {
  request: RawLeaveRequest;
  message?: string;
  notificationSummary?: {
    managerNotified: boolean;
    approverCount?: number;
  };
}

// ─── Response transformers ────────────────────────────────────────────────────

function transformBalance(b: RawBalance): LeaveBalance {
  return {
    leaveTypeId: b.leaveTypeId,
    leaveTypeName: b.leaveType?.name ?? '',
    entitled: b.totalDays,
    used: b.usedDays,
    pending: b.pendingDays,
    remaining: b.availableDays ?? b.remainingDays,
    carriedOver: 0,
    isAccrued: b.leaveType?.isAccrued ?? false,
    accrued: b.accruedDays,
  };
}

function transformRequest(r: RawLeaveRequest): LeaveRequest {
  const status = r.status.toUpperCase();
  return {
    id: r.id,
    tenantSlug: '',
    employeeId: r.employeeId,
    employeeName: r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : '',
    employeeAvatarUrl: r.employee?.avatarUrl,
    leaveTypeId: r.leaveTypeId,
    leaveTypeName: r.leaveType?.name ?? '',
    isPaid: r.leaveType?.isPaid ?? false,
    startDate: r.startDate,
    endDate: r.endDate,
    totalDays: r.totalDays,
    reason: r.reason,
    documentationUrl: r.documentationUrl,
    status: status as LeaveRequest['status'],
    reviewedBy: r.approvedBy ?? r.rejectedBy ?? undefined,
    reviewedByName: r.approvedByName ?? r.rejectedByName ?? undefined,
    reviewedAt: r.approvedAt ?? r.rejectedAt ?? undefined,
    reviewNote: r.rejectionNote ?? undefined,
    revokedAt: r.revokedAt ?? undefined,
    revocationNote: r.revocationNote ?? undefined,
    revokedByName: r.revokedByName ?? undefined,
    originalEndDate: r.originalEndDate ?? undefined,
    originalTotalDays: r.originalTotalDays ?? undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    coverageEmployee: r.coverageEmployee,
  };
}

// ─── Leave Types ──────────────────────────────────────────────────────────────

export function useLeaveTypes(tenantSlug: string) {
  return useQuery({
    queryKey: leaveKeys.types(tenantSlug),
    queryFn: async () => {
      const res = await api.get<LeaveType[]>('/hr/leave/types');
      return res.data;
    },
  });
}

export function useCreateLeaveType(tenantSlug: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CreateLeaveTypeDto) => {
      const res = await api.post<LeaveType>('/hr/leave/types', payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.types(tenantSlug) });
    },
  });
}

export function useUpdateLeaveType(tenantSlug: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...payload }: CreateLeaveTypeDto & { id: string }) => {
      const res = await api.patch<LeaveType>(`/hr/leave/types/${id}`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.types(tenantSlug) });
    },
  });
}

export function useDeleteLeaveType(tenantSlug: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/hr/leave/types/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.types(tenantSlug) });
    },
  });
}

// ─── Leave Requests ───────────────────────────────────────────────────────────

export function useLeaveRequests(status?: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: leaveKeys.requests(status),
    queryFn: async () => {
      const res = await api.get<RawLeaveRequest[]>('/hr/leave/requests', {
        params: status ? { status } : undefined,
      });
      return res.data.map(transformRequest);
    },
    enabled: options?.enabled ?? true,
  });
}

/**
 * Every employee's leave requests. Needs the read-all-leaves permission; unlike
 * `useLeaveRequests`, it never narrows to the caller's own requests.
 */
export function useAllLeaveRequests(status?: string) {
  return useQuery({
    queryKey: leaveKeys.companyRequests(status),
    queryFn: async () => {
      const res = await api.get<RawLeaveRequest[]>('/hr/leave/requests/all', {
        params: status ? { status } : undefined,
      });
      return res.data.map(transformRequest);
    },
  });
}

export function useMyLeaveRequests() {
  return useQuery({
    queryKey: leaveKeys.myRequests(),
    queryFn: async () => {
      const res = await api.get<RawLeaveRequest[]>('/hr/leave/requests/my');
      return res.data.map(transformRequest);
    },
  });
}

/**
 * Company-wide, read-only list of employees currently on approved leave.
 * Unlike `useLeaveRequests`, this is not scoped by role — every employee
 * can see who is on leave today (no request detail, just the fact).
 */
export function useEmployeesOnLeaveToday() {
  return useQuery({
    queryKey: leaveKeys.onLeaveToday(),
    queryFn: async () => {
      const res = await api.get<{ employeeIds: string[] }>('/hr/leave/requests/on-leave-today');
      return res.data.employeeIds;
    },
  });
}

export function useCreateLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CreateLeaveRequestDto) => {
      const res = await api.post<RawCreateLeaveRequestResponse>('/hr/leave/requests', payload);
      return {
        request: transformRequest(res.data.request),
        message: res.data.message,
        notificationSummary: res.data.notificationSummary,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.requestsBase() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.myRequests() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.balances() });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** Records leave for another employee as already approved (needs leave:APPROVE). */
export function useCreateLeaveRequestOnBehalf() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CreateOnBehalfLeaveRequestDto) => {
      const res = await api.post<RawCreateLeaveRequestResponse>(
        '/hr/leave/requests/on-behalf',
        payload,
      );
      return {
        request: transformRequest(res.data.request),
        message: res.data.message,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.requestsBase() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.balances() });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useReviewLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      action,
      note,
      confirmExceedsAccrued,
    }: {
      id: string;
      action: 'APPROVED' | 'REJECTED';
      note?: string;
      /** Approve past the days accrued so far; without it the server asks first (EXCEEDS_ACCRUED). */
      confirmExceedsAccrued?: boolean;
    }) => {
      const res = await api.patch<RawLeaveRequest>(`/hr/leave/requests/${id}/review`, {
        action,
        note,
        confirmExceedsAccrued,
      });
      return transformRequest(res.data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.requestsBase() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.myRequests() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.balances() });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** Ends an approved leave early (approvers only). The server decides the cut-off: today. */
export function useRevokeLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const res = await api.patch<RawLeaveRequest & { daysUsed: number; daysRefunded: number }>(
        `/hr/leave/requests/${id}/revoke`,
        { note },
      );
      return { daysUsed: res.data.daysUsed, daysRefunded: res.data.daysRefunded };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.requestsBase() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.myRequests() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.balances() });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCancelLeaveRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/hr/leave/requests/${id}/cancel`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: leaveKeys.requestsBase() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.myRequests() });
      queryClient.invalidateQueries({ queryKey: leaveKeys.balances() });
    },
  });
}

// ─── Leave Balances ───────────────────────────────────────────────────────────

export function useLeaveBalances(employeeId?: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: leaveKeys.balances(employeeId),
    queryFn: async () => {
      const url = employeeId ? `/hr/leave/balances/${employeeId}` : '/hr/leave/balances/me';
      const res = await api.get<RawBalance[]>(url);
      return res.data.map(transformBalance);
    },
    enabled: options?.enabled ?? true,
  });
}
