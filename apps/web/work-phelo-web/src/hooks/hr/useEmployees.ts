import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  Employee,
  EmployeeOption,
  EmployeeAllowance,
  EmployeeDeduction,
  EmployeeDocument,
  CreateEmployeePayload,
  UpdateEmployeePayload,
  AddAllowancePayload,
  UpdateAllowancePayload,
  CreateDeductionPayload,
  UpdateDeductionPayload,
  DocumentType,
  EmployeeQuery,
  OffboardingRecord,
  InitiateOffboardDto,
  UpdateChecklistDto,
  ResignationPayload,
  ResignationRecord,
  EmployeeSystemAccess,
} from '@/types/hr';
import type { EmployeeImportRow, BulkImportRowResult } from '@/lib/hr/bulkImportTypes';

function normalizeDeduction(deduction: EmployeeDeduction): EmployeeDeduction {
  return {
    ...deduction,
    totalAmount: Number(deduction.totalAmount),
    monthlyRate: Number(deduction.monthlyRate),
    amountPaid: Number(deduction.amountPaid),
  };
}

function normalizeEmployee(employee: Employee): Employee {
  return {
    ...employee,
    deductions: employee.deductions?.map(normalizeDeduction),
  };
}

export function useEmployees(query?: EmployeeQuery) {
  return useQuery({
    queryKey: ['employees', query],
    queryFn: async () => {
      const res = await api.get<{ employees: Employee[]; meta: { total: number } }>(
        '/hr/employees',
        { params: query },
      );
      return {
        data: res.data.employees.map(normalizeEmployee),
        total: res.data.meta.total,
      };
    },
  });
}

export function useAllEmployees(
  query?: Omit<EmployeeQuery, 'page' | 'limit'>,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ['employees', 'all', query],
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const pageSize = 100;
      const firstPage = await api.get<{
        employees: Employee[];
        meta: { total: number };
      }>('/hr/employees', {
        params: { ...query, page: 1, limit: pageSize },
      });
      const total = firstPage.data.meta.total;
      const totalPages = Math.ceil(total / pageSize);

      if (totalPages <= 1) {
        return { data: firstPage.data.employees.map(normalizeEmployee), total };
      }

      const remainingPages = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, index) =>
          api.get<{ employees: Employee[]; meta: { total: number } }>('/hr/employees', {
            params: { ...query, page: index + 2, limit: pageSize },
          }),
        ),
      );

      return {
        data: [
          ...firstPage.data.employees,
          ...remainingPages.flatMap((res) => res.data.employees),
        ].map(normalizeEmployee),
        total,
      };
    },
  });
}

export function useEmployeeOptions() {
  return useQuery({
    queryKey: ['employee-options'],
    queryFn: async () => {
      const res = await api.get<EmployeeOption[]>('/hr/employees/options');
      return res.data;
    },
  });
}

export function useEmployee(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['employees', id],
    queryFn: async () => {
      const res = await api.get<Employee>(`/hr/employees/${id}`);
      return res.data;
    },
    enabled: !!id && (options?.enabled ?? true),
  });
}

export function useMyProfile() {
  return useQuery({
    queryKey: ['employees', 'me'],
    queryFn: async () => {
      const res = await api.get<Employee>('/hr/employees/me');
      return res.data;
    },
  });
}

export function useCreateEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    // The backend requires an Idempotency-Key so a retry after a lost response replays the
    // same create instead of making a duplicate. Callers keep one key per form submission.
    mutationFn: async ({
      payload,
      idempotencyKey,
    }: {
      payload: CreateEmployeePayload;
      idempotencyKey: string;
    }) => {
      const res = await api.post<Employee>('/hr/employees', payload, {
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['recruitment', 'candidates'] });
    },
  });
}

export function useBulkImportEmployees() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (rows: EmployeeImportRow[]) => {
      const payload = rows.map((row) => ({
        rowNumber: row.rowNumber,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
        phone: row.phone,
        gender: row.gender,
        departmentName: row.departmentName,
        branchName: row.branchName,
        jobTitle: row.jobTitle,
        managerName: row.managerName,
        hireDate: row.hireDate,
        employmentType: row.employmentType,
        contractEndDate: row.contractEndDate,
        compensationType: row.compensationType,
        basicSalary: row.basicSalary,
      }));
      const res = await api.post<BulkImportRowResult[]>('/hr/employees/bulk-import', {
        rows: payload,
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdateEmployee() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...payload }: UpdateEmployeePayload & { id: string }) => {
      const res = await api.patch<Employee>(`/hr/employees/${id}`, payload);
      return res.data;
    },
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees', id] });
      queryClient.invalidateQueries({ queryKey: ['employees', 'me'] });
      queryClient.invalidateQueries({ queryKey: ['employee-options'] });
      queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
  });
}

export function useUpdateMyProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: UpdateEmployeePayload) => {
      const res = await api.patch<Employee>('/hr/employees/me', payload);
      return res.data;
    },
    onSuccess: (employee) => {
      queryClient.invalidateQueries({ queryKey: ['employees', 'me'] });
      queryClient.invalidateQueries({ queryKey: ['employees', employee.id] });
      queryClient.invalidateQueries({ queryKey: ['employee-options'] });
    },
  });
}

export function useOffboardingRecord(employeeId: string) {
  return useQuery({
    queryKey: ['employees', employeeId, 'offboarding'],
    queryFn: async () => {
      const res = await api.get<OffboardingRecord | null>(`/hr/employees/${employeeId}/offboard`);
      return res.data;
    },
    enabled: !!employeeId,
  });
}

export function useInitiateOffboard(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dto: InitiateOffboardDto) => {
      const res = await api.post<OffboardingRecord>(`/hr/employees/${employeeId}/offboard`, dto);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'offboarding'],
      });
    },
  });
}

export function useUpdateOffboardChecklist(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dto: UpdateChecklistDto) => {
      const res = await api.patch<OffboardingRecord>(
        `/hr/employees/${employeeId}/offboard/checklist`,
        dto,
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'offboarding'],
      });
    },
  });
}

export function useCompleteOffboard(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.post(`/hr/employees/${employeeId}/offboard/complete`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'offboarding'],
      });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useResignationRecord(employeeId: string) {
  return useQuery({
    queryKey: ['employees', employeeId, 'resignation'],
    queryFn: async () => {
      const res = await api.get<ResignationRecord | null>(
        `/hr/employees/${employeeId}/resignation`,
      );
      return res.data;
    },
    enabled: !!employeeId,
  });
}

export function useResignEmployee(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ResignationPayload) => {
      const res = await api.post(`/hr/employees/${employeeId}/resignation`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'resignation'] });
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
    },
  });
}

export function useWithdrawResignation(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.delete(`/hr/employees/${employeeId}/resignation`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'resignation'] });
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
    },
  });
}

export function useDismissResignation(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.patch(`/hr/employees/${employeeId}/resignation/dismiss`, {});
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'resignation'] });
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
    },
  });
}

const ACCESS_POLL_MS = 5000;
const ACCESS_POLL_LIMIT = 24;

/** Where an employee's login stands. Polls for a while when an invite is still being set up. */
export function useEmployeeSystemAccess(employeeId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['employees', employeeId, 'system-access'],
    queryFn: async () => {
      const res = await api.get<EmployeeSystemAccess>(`/hr/employees/${employeeId}/system-access`);
      return res.data;
    },
    enabled: !!employeeId && (options?.enabled ?? true),
    // Needs users:VIEW, which someone allowed to invite may not have.
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === 'PROVISIONING' && query.state.dataUpdateCount < ACCESS_POLL_LIMIT
        ? ACCESS_POLL_MS
        : false,
  });
}

/** Queues a login and invite for an employee who has no system access. */
export function useGrantEmployeeAccess() {
  const queryClient = useQueryClient();
  // Retrying the same employee and email reuses its key, so a lost response can't invite twice.
  const keys = useRef(new Map<string, string>());

  return useMutation({
    mutationFn: async ({ employeeId, email }: { employeeId: string; email: string }) => {
      const request = `${employeeId}:${email}`;
      const key = keys.current.get(request) ?? `grant:${crypto.randomUUID()}`;
      keys.current.set(request, key);
      const res = await api.post(
        `/hr/employees/${employeeId}/system-access/grant`,
        { email },
        { headers: { 'Idempotency-Key': key } },
      );
      return res.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }),
  });
}

export function useResendEmployeeInvite() {
  return useMutation({
    mutationFn: async (employeeId: string) => {
      // Resend is now a queued (202) operation that needs a key and a reason.
      const res = await api.post(
        `/hr/employees/${employeeId}/resend-invite`,
        { reason: 'Invite resent from the employee profile' },
        { headers: { 'Idempotency-Key': `resend:${employeeId}:${crypto.randomUUID()}` } },
      );
      return res.data;
    },
  });
}

export function useListAllowances(employeeId: string) {
  return useQuery({
    queryKey: ['employees', employeeId, 'allowances'],
    queryFn: async () => {
      const res = await api.get<EmployeeAllowance[]>(`/hr/employees/${employeeId}/allowances`);
      return res.data;
    },
    enabled: !!employeeId,
  });
}

export function useAddAllowance(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: AddAllowancePayload) => {
      const res = await api.post<EmployeeAllowance>(
        `/hr/employees/${employeeId}/allowances`,
        payload,
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'allowances'],
      });
    },
  });
}

export function useUpdateAllowance(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      allowanceId,
      payload,
    }: {
      allowanceId: string;
      payload: UpdateAllowancePayload;
    }) => {
      const res = await api.patch<EmployeeAllowance>(
        `/hr/employees/${employeeId}/allowances/${allowanceId}`,
        payload,
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'allowances'],
      });
    },
  });
}

export function useDeleteAllowance(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (allowanceId: string) => {
      await api.delete(`/hr/employees/${employeeId}/allowances/${allowanceId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId] });
      queryClient.invalidateQueries({
        queryKey: ['employees', employeeId, 'allowances'],
      });
    },
  });
}

export function useEmployeeDocuments(employeeId: string) {
  return useQuery({
    queryKey: ['employees', employeeId, 'documents'],
    queryFn: async () => {
      const res = await api.get<EmployeeDocument[]>(`/hr/employees/${employeeId}/documents`);
      return res.data;
    },
    enabled: !!employeeId,
  });
}

export function useMyEmployeeDocuments() {
  return useQuery({
    queryKey: ['employees', 'me', 'documents'],
    queryFn: async () => {
      const res = await api.get<EmployeeDocument[]>('/hr/employees/me/documents');
      return res.data;
    },
  });
}

export interface UploadEmployeeDocumentInput {
  file: File;
  type: DocumentType;
  customType?: string;
  expiresAt?: string;
}

export function useUploadEmployeeDocument(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, type, customType, expiresAt }: UploadEmployeeDocumentInput) => {
      const form = new FormData();
      form.append('file', file);
      form.append('type', type);
      if (customType) form.append('customType', customType);
      if (expiresAt) form.append('expiresAt', expiresAt);
      const res = await api.post<EmployeeDocument>(`/hr/employees/${employeeId}/documents`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'documents'] });
      queryClient.invalidateQueries({ queryKey: ['employees', 'me', 'documents'] });
      // A licence image going or coming changes whether the licence counts.
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'driver-licence'] });
      queryClient.invalidateQueries({ queryKey: ['employees', 'me', 'driver-licence'] });
    },
  });
}

export function useDeleteEmployeeDocument(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (documentId: string) => {
      await api.delete(`/hr/employees/${employeeId}/documents/${documentId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'documents'] });
      queryClient.invalidateQueries({ queryKey: ['employees', 'me', 'documents'] });
      // A licence image going or coming changes whether the licence counts.
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'driver-licence'] });
      queryClient.invalidateQueries({ queryKey: ['employees', 'me', 'driver-licence'] });
    },
  });
}

export function useEmployeeDeductions(employeeId: string) {
  return useQuery({
    queryKey: ['employees', employeeId, 'deductions'],
    queryFn: async () => {
      const res = await api.get<EmployeeDeduction[]>(`/hr/employees/${employeeId}/deductions`);
      return res.data.map(normalizeDeduction);
    },
    enabled: !!employeeId,
  });
}

export function useCreateDeduction(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateDeductionPayload) => {
      const res = await api.post<EmployeeDeduction>(
        `/hr/employees/${employeeId}/deductions`,
        payload,
      );
      return normalizeDeduction(res.data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'deductions'] });
    },
  });
}

export function useUpdateDeduction(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      deductionId,
      ...payload
    }: UpdateDeductionPayload & { deductionId: string }) => {
      const res = await api.patch<EmployeeDeduction>(
        `/hr/employees/${employeeId}/deductions/${deductionId}`,
        payload,
      );
      return normalizeDeduction(res.data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'deductions'] });
    },
  });
}

export function useDeleteDeduction(employeeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deductionId: string) => {
      await api.delete(`/hr/employees/${employeeId}/deductions/${deductionId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'deductions'] });
    },
  });
}
