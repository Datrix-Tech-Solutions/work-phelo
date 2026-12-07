import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryApi, inventoryKeys } from '@/hooks/inventory/inventoryApi';

export interface WarehousePerson {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
}

export interface WarehouseStaffList {
  manager: WarehousePerson | null;
  staff: WarehousePerson[];
  canAssign: boolean;
  canSetManager: boolean;
}

export const personName = (p: Pick<WarehousePerson, 'firstName' | 'lastName'>) =>
  `${p.firstName} ${p.lastName}`.trim() || 'Unknown user';

const staffKey = ['inventory', 'warehouse-staff'] as const;

/** Users with inventory permissions, who can be made staff or manager. */
export function useWarehouseStaffCandidates(enabled: boolean) {
  const { data, isLoading } = useQuery({
    queryKey: [...staffKey, 'candidates'],
    queryFn: () => inventoryApi.get<WarehousePerson[]>('/warehouse-staff/candidates'),
    enabled,
  });
  return { candidates: data ?? [], isLoading };
}

export function useWarehouseStaff(warehouseId: string) {
  const { data, isLoading, error } = useQuery({
    queryKey: [...staffKey, warehouseId],
    queryFn: () => inventoryApi.get<WarehouseStaffList>(`/warehouse-staff/${warehouseId}`),
  });
  return { data, isLoading, error };
}

export function useWarehouseStaffActions() {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: staffKey });
    queryClient.invalidateQueries({ queryKey: inventoryKeys.locations });
  };
  const add = useMutation({
    mutationFn: ({ warehouseId, userIds }: { warehouseId: string; userIds: string[] }) =>
      inventoryApi.post(`/warehouse-staff/${warehouseId}`, { userIds }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: ({ warehouseId, userId }: { warehouseId: string; userId: string }) =>
      inventoryApi.delete(`/warehouse-staff/${warehouseId}/${userId}`),
    onSuccess: refresh,
  });
  const manager = useMutation({
    mutationFn: ({ warehouseId, userId }: { warehouseId: string; userId: string | null }) =>
      inventoryApi.put(`/warehouse-staff/${warehouseId}/manager`, { userId }),
    onSuccess: refresh,
  });
  return {
    addStaff: add.mutateAsync,
    isAdding: add.isPending,
    removeStaff: remove.mutateAsync,
    isRemoving: remove.isPending,
    setManager: manager.mutateAsync,
    isSettingManager: manager.isPending,
  };
}
