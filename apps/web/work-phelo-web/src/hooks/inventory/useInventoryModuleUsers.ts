import { useModuleUsers, type ModuleUser } from '@/hooks/useModuleUsers';

export type InventoryModuleUser = ModuleUser;

/** Users who hold at least one inventory permission, through a role or a direct grant. */
export function useInventoryModuleUsers() {
  // Inventory sits inside the Operations module alongside other areas, hence the prefix.
  return useModuleUsers('OPERATIONS', 'operations.inventory.');
}
