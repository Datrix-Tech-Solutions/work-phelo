'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Avatar } from '@/components/atoms/Avatar';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { Column, DataTable, RowAction } from '@/components/organisms/shared/DataTable';
import { usePermission } from '@/hooks/hr/usePermission';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { Permission } from '@/lib/permissionMap';
import { DonorClientModal } from '@/components/organisms/hr/timesheet/DonorClientModal';
import { useProjectClients } from '@/hooks/hr/useProjectClients';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { ProjectClient } from '@/types/hr';
import { DonorClientDetails } from '@/types/timesheet';

const SEARCH_DELAY_MS = 250;

/** A client's name from project management, with the details kept for it here. */
type DonorClientRow = ProjectClient & Partial<DonorClientDetails>;

const detail = (value?: string) => <span className="text-sm text-gray-600">{value || '—'}</span>;

const COLUMNS: Column<DonorClientRow>[] = [
  {
    key: 'name',
    label: 'Name',
    width: 'minmax(200px, 1.5fr)',
    render: (r) => (
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={r.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-medium text-gray-900">{r.name}</p>
          {r.businessType && <p className="truncate text-xs text-gray-400">{r.businessType}</p>}
        </div>
      </div>
    ),
  },
  {
    key: 'country',
    label: 'Country',
    width: 'minmax(120px, 1fr)',
    render: (r) => detail(r.country),
  },
  {
    key: 'address',
    label: 'Address',
    width: 'minmax(180px, 1.5fr)',
    render: (r) => detail(r.address),
  },
  {
    key: 'contactPerson',
    label: 'Contact Person',
    width: 'minmax(150px, 1fr)',
    render: (r) => detail(r.contactPerson),
  },
  {
    key: 'phone',
    label: 'Phone Number',
    width: 'minmax(140px, 1fr)',
    render: (r) => detail(r.phone),
  },
];

/** The clients made from project management, which are Time Sheet's donors and clients too. */
export function DonorsClientsTable() {
  const router = useRouter();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const [search, setSearch] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [editing, setEditing] = useState<DonorClientRow>();
  const [status, setStatus] = useState('active');
  const { save } = useSaveAction();
  const canCreate = usePermission(Permission.CREATE_TIME_PROGRAMME);
  const canUpdate = usePermission(Permission.UPDATE_TIME_PROGRAMME);
  const canManage = canCreate || canUpdate;
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: clients = [], isLoading } = useProjectClients(debouncedSearch);
  const { donorDetails, updateDonorDetails } = useTimeSheetRecords();
  const rows: DonorClientRow[] = clients
    .map((c) => ({ ...c, ...donorDetails[c.id] }))
    .filter((c) => !!c.archived === (status === 'archived'));

  const openForm = (row?: DonorClientRow) => {
    setEditing(row);
    setPanelOpen(true);
  };

  const setArchived = (row: DonorClientRow, archived: boolean) =>
    save(
      () => updateDonorDetails(row.id, { archived }),
      'Failed to update the donor or client',
      archived ? 'Donor or client archived' : 'Donor or client restored',
    );

  const actions = (row: DonorClientRow): RowAction[] => [
    { label: 'Edit', onClick: () => openForm(row) },
    row.archived
      ? { label: 'Restore', onClick: () => setArchived(row, false) }
      : { label: 'Archive', danger: true, onClick: () => setArchived(row, true) },
  ];

  return (
    <>
      <DataTable
        columns={COLUMNS}
        data={rows}
        isLoading={isLoading}
        rowActions={canManage ? actions : undefined}
        extraFilters={
          <div className="w-40">
            <SearchSelect
              size="sm"
              clearable={false}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'archived', label: 'Archived' },
              ]}
              value={status}
              onChange={setStatus}
            />
          </div>
        }
        emptyMessage={
          status === 'archived' ? 'No archived donors or clients' : 'No donors or clients yet'
        }
        searchPlaceholder="Search donors and clients..."
        searchValue={search}
        onSearch={setSearch}
        actionButton={
          canManage ? { label: 'Add Donor or Client', onClick: () => openForm() } : undefined
        }
        currentPage={1}
        totalPages={1}
        onPageChange={() => {}}
        noInternalScroll
        onRowClick={(row) => router.push(`/${tenantSlug}/hr/timesheet/donors-clients/${row.id}`)}
      />
      <DonorClientModal isOpen={panelOpen} client={editing} onClose={() => setPanelOpen(false)} />
    </>
  );
}
