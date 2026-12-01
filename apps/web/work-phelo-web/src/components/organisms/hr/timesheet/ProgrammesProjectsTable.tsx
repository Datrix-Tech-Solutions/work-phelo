'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { Column, DataTable, RowAction } from '@/components/organisms/shared/DataTable';
import { ProgrammePanel } from '@/components/organisms/hr/timesheet/ProgrammePanel';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { usePermission } from '@/hooks/hr/usePermission';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeTotals } from '@/hooks/hr/useTimeEntries';
import { Permission } from '@/lib/permissionMap';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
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
  const { save } = useSaveAction();
  const { programmes, updateProgramme, isLoading } = useTimeSheetRecords();
  const { totals } = useTimeTotals();
  const canCreate = usePermission(Permission.CREATE_TIME_PROGRAMME);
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

  const setArchived = (programme: Programme, archived: boolean) =>
    save(
      () => updateProgramme(programme.id, { archived }),
      archived ? 'Failed to archive the project' : 'Failed to restore the project',
      archived ? 'Project archived' : 'Project restored',
    );

  const actions = (programme: Programme): RowAction[] => {
    const list: RowAction[] = [];
    const canEdit = !!programme.access?.edit;
    if (canEdit) {
      list.push({ label: 'Edit', onClick: () => openPanel({ mode: 'edit', programme }) });
    }
    if (canCreate) {
      list.push({
        label: 'Duplicate',
        variant: 'green',
        onClick: () => openPanel({ mode: 'duplicate', programme }),
      });
    }
    if (canEdit) {
      list.push(
        programme.archived
          ? { label: 'Restore', onClick: () => setArchived(programme, false) }
          : { label: 'Archive', danger: true, onClick: () => setArchived(programme, true) },
      );
    }
    return list;
  };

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
        const logged = totals
          .filter((t) => t.programmeId === p.id)
          .reduce((sum, t) => sum + t.minutes, 0);
        const worked = logged ? formatWorked(logged) : '0h';
        return text(p.estimatedHours ? `${worked} of ${p.estimatedHours}h` : worked);
      },
    },
    {
      key: 'budget',
      label: 'Budget',
      width: 'minmax(130px, 1fr)',
      render: (p) => text(p.access?.finances && p.budget ? formatMoney(p.budget) : ''),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        isLoading={isLoading}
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
        actionButton={
          canCreate ? { label: 'Add Programme', onClick: () => openPanel() } : undefined
        }
        currentPage={1}
        totalPages={1}
        noInternalScroll
        onPageChange={() => {}}
      />
      <ProgrammePanel isOpen={panelOpen} source={source} onClose={() => setPanelOpen(false)} />
    </>
  );
}
