'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { Column, DataTable, RowAction } from '@/components/organisms/shared/DataTable';
import { ProgrammePanel } from '@/components/organisms/hr/timesheet/ProgrammePanel';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { useToast } from '@/hooks/useToast';
import { formatMoney, formatWorked, totalMinutes } from '@/lib/timesheetTime';
import { Programme } from '@/types/timesheet';

const text = (value: string, title?: string) => (
  <span className="text-sm text-gray-600 truncate" title={title}>
    {value || '—'}
  </span>
);

export function ProgrammesProjectsTable() {
  const router = useRouter();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const [search, setSearch] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [source, setSource] = useState<{ mode: 'edit' | 'duplicate'; programme: Programme }>();
  const [status, setStatus] = useState('active');
  const toast = useToast();
  const { programmes, entries, updateProgramme } = useTimesheetData();
  const { data: employees = [] } = useEmployeeOptions();

  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const nameOf = (id: string) => names.get(id) ?? 'Unknown employee';

  const query = search.trim().toLowerCase();
  const rows = programmes.filter(
    (p) =>
      !!p.archived === (status === 'archived') &&
      [p.name, p.donor?.name].some((value) => value?.toLowerCase().includes(query)),
  );

  const openPanel = (next?: typeof source) => {
    setSource(next);
    setPanelOpen(true);
  };

  const setArchived = (programme: Programme, archived: boolean) => {
    updateProgramme(programme.id, { archived });
    toast.success(archived ? 'Project archived' : 'Project restored');
  };

  const actions = (programme: Programme): RowAction[] => [
    { label: 'Edit', onClick: () => openPanel({ mode: 'edit', programme }) },
    {
      label: 'Duplicate',
      variant: 'green',
      onClick: () => openPanel({ mode: 'duplicate', programme }),
    },
    programme.archived
      ? { label: 'Restore', onClick: () => setArchived(programme, false) }
      : { label: 'Archive', danger: true, onClick: () => setArchived(programme, true) },
  ];

  const columns: Column<Programme>[] = [
    {
      key: 'name',
      label: 'Project Name',
      width: 'minmax(220px, 1.5fr)',
      render: (p) => (
        <div className="flex flex-col min-w-0">
          <span className="font-medium text-gray-900 truncate">{p.name}</span>
          {p.donor && <span className="text-xs text-gray-400 truncate">{p.donor.name}</span>}
        </div>
      ),
    },
    {
      key: 'manager',
      label: 'Project Manager',
      width: 'minmax(160px, 1fr)',
      render: (p) => text(p.managerId ? nameOf(p.managerId) : ''),
    },
    {
      key: 'members',
      label: 'Members',
      width: 'minmax(120px, 1fr)',
      render: ({ memberIds }) =>
        text(
          memberIds.length ? `${memberIds.length} member${memberIds.length > 1 ? 's' : ''}` : '',
          memberIds.map(nameOf).join(', '),
        ),
    },
    {
      key: 'time',
      label: 'Time',
      width: 'minmax(130px, 1fr)',
      // Logged so far, against the estimate when there is one.
      render: (p) => {
        const logged = totalMinutes(entries.filter((e) => e.programmeId === p.id));
        const worked = logged ? formatWorked(logged) : '0h';
        return text(p.estimatedHours ? `${worked} of ${p.estimatedHours}h` : worked);
      },
    },
    {
      key: 'budget',
      label: 'Budget',
      width: 'minmax(130px, 1fr)',
      render: (p) => text(p.budget ? formatMoney(p.budget) : ''),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        onRowClick={(p) => router.push(`/${tenantSlug}/hr/timesheet/programmes-projects/${p.id}`)}
        rowActions={actions}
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
        emptyMessage={status === 'archived' ? 'No archived projects' : 'No projects yet'}
        searchPlaceholder="Search projects..."
        searchValue={search}
        onSearch={setSearch}
        actionButton={{ label: 'Add Programme', onClick: () => openPanel() }}
        currentPage={1}
        totalPages={1}
        noInternalScroll
        onPageChange={() => {}}
      />
      <ProgrammePanel isOpen={panelOpen} source={source} onClose={() => setPanelOpen(false)} />
    </>
  );
}
