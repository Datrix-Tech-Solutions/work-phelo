'use client';

import { useState } from 'react';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { Modal } from '@/components/organisms/shared/Modal';
import { Avatar } from '@/components/atoms/Avatar';
import { Button } from '@/components/atoms/Button';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { TableButton } from '@/components/atoms/TableButton';
import {
  personName,
  useWarehouseStaff,
  useWarehouseStaffActions,
  useWarehouseStaffCandidates,
  type WarehousePerson,
} from '@/hooks/inventory/useWarehouseStaff';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

const PAGE_SIZE = 10;

interface StaffRow extends WarehousePerson {
  name: string;
  role: 'Manager' | 'Staff';
}

/** The manager and staff of one warehouse. */
export function WarehouseStaffTable({ warehouseId }: { warehouseId: string }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [removing, setRemoving] = useState<StaffRow | null>(null);

  const { data, isLoading, error } = useWarehouseStaff(warehouseId);
  const canAssign = data?.canAssign ?? false;
  const { candidates } = useWarehouseStaffCandidates(adding && canAssign);
  const { addStaff, isAdding, removeStaff, isRemoving } = useWarehouseStaffActions();

  const toRow = (person: WarehousePerson, role: StaffRow['role']): StaffRow => ({
    ...person,
    name: personName(person),
    role,
  });
  const all = [
    ...(data?.manager ? [toRow(data.manager, 'Manager')] : []),
    ...(data?.staff ?? []).map((p) => toRow(p, 'Staff')),
  ];

  const term = search.trim().toLowerCase();
  const filtered = all.filter(
    (m) =>
      !term ||
      m.name.toLowerCase().includes(term) ||
      m.role.toLowerCase().includes(term) ||
      m.email.toLowerCase().includes(term),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: Column<StaffRow>[] = [
    {
      key: 'name',
      label: 'Name',
      width: 'minmax(180px, 2fr)',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={row.name} size="sm" />
          <span className="font-bold text-gray-900 truncate">{row.name}</span>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      width: 'minmax(120px, 1fr)',
      render: (row) => <span className="text-sm font-semibold text-gray-600">{row.role}</span>,
    },
    {
      key: 'email',
      label: 'Email',
      width: 'minmax(180px, 1.5fr)',
      render: (row) => <span className="text-sm text-gray-600 truncate">{row.email}</span>,
    },
    ...(canAssign
      ? [
          {
            key: 'actions',
            label: 'Actions',
            width: '120px',
            render: (row: StaffRow) =>
              // The manager is changed from the warehouse's Edit form.
              row.role === 'Staff' ? (
                <TableButton variant="red" onClick={() => setRemoving(row)}>
                  Remove
                </TableButton>
              ) : null,
          },
        ]
      : []),
  ];

  const closeAdd = () => {
    setAdding(false);
    setSelected([]);
  };

  const handleAdd = async () => {
    if (!selected.length) {
      toast.error('Select at least one person');
      return;
    }
    try {
      await addStaff({ warehouseId, userIds: selected });
      toast.success('Staff added');
      closeAdd();
    } catch (err) {
      toast.error(extractError(err, 'Could not add staff'));
    }
  };

  const handleRemove = async () => {
    if (!removing) return;
    try {
      await removeStaff({ warehouseId, userId: removing.id });
      toast.success('Staff removed');
      setRemoving(null);
    } catch (err) {
      toast.error(extractError(err, 'Could not remove staff'));
    }
  };

  const assigned = new Set(data?.staff.map((p) => p.id));

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        isLoading={isLoading}
        emptyMessage={
          error
            ? extractError(error, 'Could not load staff')
            : 'No staff assigned to this warehouse'
        }
        searchPlaceholder="Search by name, role or email..."
        searchValue={search}
        onSearch={(q) => {
          setSearch(q);
          setPage(1);
        }}
        actionButton={
          canAssign ? { label: 'Add Staff', onClick: () => setAdding(true) } : undefined
        }
        currentPage={page}
        totalPages={totalPages}
        onPageChange={setPage}
        noInternalScroll
      />

      <Modal
        isOpen={adding}
        onClose={closeAdd}
        title="Add Staff"
        description="Only users with inventory permissions can be added."
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={closeAdd}>
              Cancel
            </Button>
            <Button isLoading={isAdding} loadingText="Adding..." onClick={handleAdd}>
              Add
            </Button>
          </div>
        }
      >
        <div className="mt-4">
          <MultiSelect
            label="People"
            placeholder="Select people"
            options={candidates
              .filter((p) => !assigned.has(p.id))
              .map((p) => ({ value: p.id, label: personName(p), sublabel: p.email }))}
            value={selected}
            onChange={setSelected}
          />
        </div>
      </Modal>

      <Modal
        isOpen={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove Staff"
        description={`Remove ${removing?.name} from this warehouse? If it is their only warehouse, they will no longer be limited to any.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={isRemoving}
              loadingText="Removing..."
              onClick={handleRemove}
            >
              Remove
            </Button>
          </div>
        }
      />
    </>
  );
}
