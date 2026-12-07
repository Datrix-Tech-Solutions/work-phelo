import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { inventoryApi } from '@/hooks/inventory/inventoryApi';
import { useAuthStore } from '@/store/auth.store';

const PREFIX = 'operations.inventory.';

/** The permission area of each kind of movement. */
export const PERMISSION_AREA = {
  STOCK_IN: 'stock-in',
  STOCK_OUT: 'stock-out',
  TRANSFER: 'transfers',
  ADJUSTMENT: 'adjustments',
} as const;

const MOVEMENTS = Object.values(PERMISSION_AREA);
const SHARED_RECORDS = ['items', 'categories', 'units', 'parties'];

/** What managing a warehouse allows there. The inventory service enforces the same list. */
const MANAGER_PERMISSIONS = new Set([
  ...MOVEMENTS.flatMap((area) =>
    ['VIEW', 'CREATE', 'EDIT', 'DELETE'].map((action) => `${area}:${action}`),
  ),
  ...SHARED_RECORDS.map((area) => `${area}:VIEW`),
  'locations:VIEW',
  'locations:EDIT',
]);

interface Access {
  isAdmin: boolean;
  managedLocationIds: string[];
  assignedLocationIds: string[];
}

/**
 * Which warehouses the signed-in user may act in, so the screens only offer what will work.
 * Permissions are written without the module prefix, e.g. `stock-in:CREATE`.
 */
export function useWarehouseAccess() {
  const role = useAuthStore((s) => s.user?.role);
  const permissions = useAuthStore((s) => s.permissions);
  const { data } = useQuery({
    queryKey: ['inventory', 'warehouse-staff', 'access'],
    queryFn: () => inventoryApi.get<Access>('/warehouse-staff/access'),
  });
  const isAdmin =
    role === 'SUPER_ADMIN' ||
    role === 'TENANT_ADMIN' ||
    permissions.includes(`${PREFIX}admin:VIEW`);

  /** Whether the user's own roles grant it, whatever warehouse they manage. */
  const hasRole = useCallback(
    (permission: string) => isAdmin || permissions.includes(PREFIX + permission),
    [isAdmin, permissions],
  );

  const canAt = useCallback(
    (permission: string, warehouseId: string | null | undefined) => {
      if (isAdmin) return true;
      if (!data || !warehouseId) return false;
      if (data.managedLocationIds.includes(warehouseId) && MANAGER_PERMISSIONS.has(permission))
        return true;
      return (
        hasRole(permission) &&
        (!data.assignedLocationIds.length || data.assignedLocationIds.includes(warehouseId))
      );
    },
    [data, hasRole, isAdmin],
  );

  /** Whether there is at least one warehouse it can be done in. */
  const canSomewhere = useCallback(
    (permission: string) =>
      hasRole(permission) ||
      (!!data?.managedLocationIds.length && MANAGER_PERMISSIONS.has(permission)),
    [data, hasRole],
  );

  return { isAdmin, hasRole, canAt, canSomewhere };
}

/** The sending warehouse approves and withdraws a transfer; the receiving one receives it. */
export function useTransferRights() {
  const { canAt } = useWarehouseAccess();
  return useCallback(
    (transfer: { sourceId: string; destinationId: string }) => ({
      send: canAt('transfers:CREATE', transfer.sourceId),
      approve: canAt('transfers:EDIT', transfer.sourceId),
      receive: canAt('transfers:EDIT', transfer.destinationId),
    }),
    [canAt],
  );
}

/** A purchase order belongs to the warehouse that receives it. */
export function useOrderRights() {
  const { canAt } = useWarehouseAccess();
  return useCallback(
    (order: { warehouseId: string }) => ({
      create: canAt('stock-in:CREATE', order.warehouseId),
      approve: canAt('stock-in:EDIT', order.warehouseId),
    }),
    [canAt],
  );
}
