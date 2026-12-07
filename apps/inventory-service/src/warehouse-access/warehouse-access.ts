import { ForbiddenException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';

/**
 * A permission says what someone may do; their warehouses say where. Admins are never limited,
 * someone assigned to no warehouse is not limited, and a manager may do more in the warehouse
 * they manage than their role allows elsewhere.
 */
export interface WarehouseAccess {
  admin: boolean;
  /** Warehouses the user is staff or manager of. Empty means not limited. */
  assigned: Set<string>;
  managed: Set<string>;
  /** What the user's roles grant, without anything added for being a manager. */
  rolePermissions: Set<string>;
}

const MOVEMENTS = ['stock-in', 'stock-out', 'transfers', 'adjustments'];
const SHARED_RECORDS = ['items', 'categories', 'units', 'parties'];

/** What managing a warehouse allows there. Shared records are view only. */
export const MANAGER_PERMISSIONS = new Set([
  ...MOVEMENTS.flatMap((area) =>
    ['VIEW', 'CREATE', 'EDIT', 'DELETE'].map((action) => `operations.inventory.${area}:${action}`),
  ),
  ...SHARED_RECORDS.map((area) => `operations.inventory.${area}:VIEW`),
  'operations.inventory.locations:VIEW',
  'operations.inventory.locations:EDIT',
]);

/** Company admins and inventory admins. */
export function isInventoryAdmin(user: RequestUser): boolean {
  return (
    user.role === 'SUPER_ADMIN' ||
    user.role === 'TENANT_ADMIN' ||
    user.permissions.includes('operations.inventory.admin:VIEW')
  );
}

/** Whether any of the permissions can be used in this warehouse. */
export function canAt(access: WarehouseAccess, permissions: string[], locationId: string): boolean {
  if (access.admin) return true;
  return permissions.some((permission) => {
    if (access.managed.has(locationId) && MANAGER_PERMISSIONS.has(permission)) return true;
    return (
      access.rolePermissions.has(permission) &&
      (!access.assigned.size || access.assigned.has(locationId))
    );
  });
}

export function assertAt(
  access: WarehouseAccess,
  permissions: string[],
  ...locationIds: string[]
): void {
  if (locationIds.some((id) => !canAt(access, permissions, id)))
    throw new ForbiddenException("You don't have access to this warehouse.");
}

/** Permission held by the user's own roles, ignoring what managing a warehouse adds. */
export function assertRole(access: WarehouseAccess, permission: string): void {
  if (!access.admin && !access.rolePermissions.has(permission))
    throw new ForbiddenException(
      "You don't have permission to access this. Contact your administrator.",
    );
}
