import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryApi } from '@/hooks/inventory/inventoryApi';
import type { ApprovalProof } from '@/hooks/inventory/useApprovalVerification';

export interface ApprovalSettings {
  /** Whether approving needs an emailed code. */
  requireCode: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export const approvalSettingsKey = ['inventory', 'approval-settings'] as const;

export function useApprovalSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: approvalSettingsKey,
    queryFn: () => inventoryApi.get<ApprovalSettings>('/approval-settings'),
  });
  const change = useMutation({
    mutationFn: (body: { requireCode: boolean } & ApprovalProof) =>
      inventoryApi.put<ApprovalSettings>('/approval-settings', body),
    onSuccess: (settings) => queryClient.setQueryData(approvalSettingsKey, settings),
  });

  return {
    settings: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    changeSettings: change.mutateAsync,
    isChanging: change.isPending,
    refreshSettings: () => queryClient.invalidateQueries({ queryKey: approvalSettingsKey }),
  };
}
