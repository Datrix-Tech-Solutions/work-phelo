'use client';

import {
  PermissionPillSections,
  buildPermissionResources,
  inferTagsFromResources,
  pairs,
  type PermissionPair,
  type PermissionSection,
} from '@/components/molecules/roles/PermissionPillSections';
import type { PermissionSetResourceDto } from '@/types/roles';

const PREFIX = 'operations.inventory.';

/** Marks an inventory admin, who is never limited to particular warehouses. */
const INVENTORY_ADMIN_RESOURCE = `${PREFIX}admin`;

const viewAndManage = (key: string, label: string, group: string): PermissionSection => ({
  key,
  label,
  group,
  tags: [
    { key: `view_inventory_${key}`, label: `View ${label}` },
    {
      key: `manage_inventory_${key}`,
      label: `Manage ${label}`,
      implies: [`view_inventory_${key}`],
    },
  ],
});

const movement = (
  key: string,
  label: string,
  approveLabel = `Approve ${label}`,
): PermissionSection => ({
  key,
  label,
  group: 'Stock',
  tags: [
    { key: `view_inventory_${key}`, label: `View ${label}` },
    {
      key: `create_inventory_${key}`,
      label: `Create ${label}`,
      implies: [`view_inventory_${key}`],
    },
    { key: `approve_inventory_${key}`, label: approveLabel, implies: [`view_inventory_${key}`] },
  ],
});

const adjustments = movement('adjustments', 'Adjustments');

export const INVENTORY_PERMISSION_SECTIONS: PermissionSection[] = [
  movement('stock_in', 'Stock In'),
  movement('stock_out', 'Stock Out'),
  movement('transfers', 'Transfers', 'Approve and Receive Transfers'),
  {
    ...adjustments,
    tags: [
      ...adjustments.tags,
      {
        key: 'delete_inventory_adjustment_reasons',
        label: 'Delete Adjustment Reasons',
        implies: ['view_inventory_adjustments'],
      },
    ],
  },
  viewAndManage('items', 'Items', 'Records'),
  viewAndManage('categories', 'Categories', 'Records'),
  viewAndManage('units', 'Units', 'Records'),
  viewAndManage('parties', 'Suppliers and Customers', 'Records'),
  viewAndManage('warehouses', 'Warehouses', 'Records'),
];

const CRUD = ['VIEW', 'CREATE', 'EDIT', 'DELETE'];

/** A movement page is no use without the items and warehouses it picks from. */
const movementPairs = (resource: string, actions: string[]): PermissionPair[] => [
  ...pairs(`${PREFIX}${resource}`, actions),
  ...pairs(`${PREFIX}items`, ['VIEW']),
  ...pairs(`${PREFIX}locations`, ['VIEW']),
];

const movementMapping = (key: string, resource: string): Record<string, PermissionPair[]> => ({
  [`view_inventory_${key}`]: movementPairs(resource, ['VIEW']),
  [`create_inventory_${key}`]: movementPairs(resource, ['VIEW', 'CREATE']),
  // The backend treats EDIT on a movement as approving it.
  [`approve_inventory_${key}`]: movementPairs(resource, ['VIEW', 'EDIT']),
});

const recordMapping = (
  key: string,
  resource: string,
  manage = CRUD,
): Record<string, PermissionPair[]> => ({
  [`view_inventory_${key}`]: pairs(`${PREFIX}${resource}`, ['VIEW']),
  [`manage_inventory_${key}`]: pairs(`${PREFIX}${resource}`, manage),
});

export const INVENTORY_PERMISSION_TAG_MAPPING: Record<string, PermissionPair[]> = {
  ...movementMapping('stock_in', 'stock-in'),
  ...movementMapping('stock_out', 'stock-out'),
  ...movementMapping('transfers', 'transfers'),
  ...movementMapping('adjustments', 'adjustments'),
  delete_inventory_adjustment_reasons: movementPairs('adjustments', ['VIEW', 'DELETE']),
  ...recordMapping('items', 'items', ['VIEW', 'CREATE', 'EDIT']),
  ...recordMapping('categories', 'categories'),
  ...recordMapping('units', 'units'),
  ...recordMapping('parties', 'parties'),
  ...recordMapping('warehouses', 'locations'),
};

/** Every inventory permission plus role management — granted by the Inventory Admin tag in HR roles. */
export const INVENTORY_ADMIN_PERMISSIONS: PermissionPair[] = [
  ...new Map(
    [
      ...Object.values(INVENTORY_PERMISSION_TAG_MAPPING).flat(),
      ...pairs(INVENTORY_ADMIN_RESOURCE, ['VIEW']),
      ...pairs('permission-sets', ['VIEW', 'CREATE', 'EDIT', 'DELETE', 'ASSIGN']),
      ...pairs('users', ['VIEW']),
    ].map((p) => [`${p.resource}:${p.action}`, p] as const),
  ).values(),
];

export const isInventoryResource = (name: string) => name.startsWith(PREFIX);

export function buildInventoryPermissionResources(
  selectedKeys: string[],
  resourceIdMap: Map<string, string>,
): PermissionSetResourceDto[] {
  return buildPermissionResources(INVENTORY_PERMISSION_TAG_MAPPING, selectedKeys, resourceIdMap);
}

export function inferInventoryTagsFromResources(
  resources: Array<{ resource: { name: string }; action: string }>,
): string[] {
  return inferTagsFromResources(INVENTORY_PERMISSION_TAG_MAPPING, resources);
}

/**
 * What an edit on the inventory page must leave alone: other modules' permissions, and the admin
 * marker for as long as the role still has every inventory permission.
 */
export function preservedOnInventoryEdit<T extends { resource: { name: string } }>(
  resources: T[],
  selectedKeys: string[],
): T[] {
  const stillFull = Object.keys(INVENTORY_PERMISSION_TAG_MAPPING).every((key) =>
    selectedKeys.includes(key),
  );
  return resources.filter(
    ({ resource }) =>
      !isInventoryResource(resource.name) ||
      (resource.name === INVENTORY_ADMIN_RESOURCE && stillFull),
  );
}

interface InventoryPermissionSectionsProps {
  value: string[];
  onChange: (value: string[]) => void;
}

export function InventoryPermissionSections({ value, onChange }: InventoryPermissionSectionsProps) {
  return (
    <PermissionPillSections
      sections={INVENTORY_PERMISSION_SECTIONS}
      value={value}
      onChange={onChange}
    />
  );
}
