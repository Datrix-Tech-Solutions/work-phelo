'use client';

import { useState } from 'react';
import { Avatar } from '@/components/atoms/Avatar';
import { Badge, type BadgeProps } from '@/components/atoms/Badge';
import { TableButton } from '@/components/atoms/TableButton';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { useTenantAudit } from '@/hooks/useTenants';
import type { AuditLog } from '@/types/tenant';

const PAGE_SIZE = 10;

/** "TENANT_ADMIN" or "TenantModuleIntegration" as "Tenant admin" / "Tenant module integration". */
function humanise(value: string) {
  const words = value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What happened, in words. Company settings changes say which setting. */
function describe({ action, resource, changes }: AuditLog) {
  if (changes?.type === 'FEATURE_CONFIG_UPDATED') return 'Changed module features';
  if (changes?.type === 'LABEL_CONFIG_UPDATED') return 'Renamed a feature';
  if (changes?.modules) return 'Changed module access';
  return `${humanise(action)} · ${humanise(resource)}`;
}

/** The individual changes of a company settings entry, e.g. "hr.payroll: disabled → enabled". */
function changeLines({ changes }: AuditLog) {
  return changes?.modules ?? changes?.changes ?? [];
}

const actorName = (log: AuditLog) => log.userEmail ?? 'Super Admin';

function actionVariant(action: string): BadgeProps['variant'] {
  if (action === 'DELETE') return 'danger';
  if (action === 'CREATE') return 'success';
  if (action === 'UPDATE') return 'info';
  return 'neutral';
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function StatusPill({ status }: { status: AuditLog['status'] }) {
  const failed = status === 'FAILURE';
  return <Badge label={failed ? 'Failed' : 'Success'} variant={failed ? 'danger' : 'success'} />;
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</span>
      <span className="text-sm text-gray-800 wrap-break-word">{value ?? '—'}</span>
    </div>
  );
}

function ChangesBlock({ label, data }: { label: string; data?: Record<string, unknown> }) {
  if (!data || Object.keys(data).length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{label}</span>
      <div className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 flex flex-col gap-1.5">
        {Object.entries(data).map(([k, v]) => (
          <div key={k} className="flex gap-2 text-sm">
            <span className="text-gray-500 shrink-0 w-32 truncate">{k}</span>
            <span className="text-gray-800 break-all">{String(v ?? '—')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const COLUMNS: Column<AuditLog>[] = [
  {
    key: 'userEmail',
    label: 'User',
    width: '2fr',
    render: (row) => (
      <div className="flex items-center gap-2 min-w-0">
        <Avatar name={actorName(row)} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-900">{actorName(row)}</p>
          <p className="truncate text-xs text-gray-400">
            {row.userRole ? humanise(row.userRole) : 'Super Admin'}
          </p>
        </div>
      </div>
    ),
  },
  {
    key: 'activity',
    label: 'Activity',
    width: '2.5fr',
    render: (row) => {
      const lines = changeLines(row);
      return (
        <div className="min-w-0">
          <p className="truncate text-sm text-gray-900">{describe(row)}</p>
          {lines.length > 0 && (
            <p className="truncate text-xs text-gray-400">
              {lines[0]}
              {lines.length > 1 && ` +${lines.length - 1} more`}
            </p>
          )}
        </div>
      );
    },
  },
  {
    key: 'action',
    label: 'Action',
    render: (row) => <Badge label={humanise(row.action)} variant={actionVariant(row.action)} />,
  },
  {
    key: 'createdAt',
    label: 'When',
    render: (row) => (
      <div className="tabular-nums">
        <p className="text-sm text-gray-700">{formatDate(row.createdAt)}</p>
        <p className="text-xs text-gray-400">{formatTime(row.createdAt)}</p>
      </div>
    ),
  },
  { key: 'status', label: 'Status', render: (row) => <StatusPill status={row.status} /> },
];

export function TenantAuditTable({ tenantId }: { tenantId: string }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const { data, isLoading } = useTenantAudit(tenantId, page, PAGE_SIZE);

  const columns: Column<AuditLog>[] = [
    ...COLUMNS,
    {
      key: 'view',
      label: '',
      width: '80px',
      render: (row) => (
        <TableButton
          variant="blue"
          onClick={(e) => {
            e.stopPropagation();
            setSelected(row);
          }}
        >
          View
        </TableButton>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        data={data?.logs ?? []}
        isLoading={isLoading}
        emptyMessage="No activity recorded yet"
        currentPage={page}
        totalPages={Math.max(1, data?.meta.totalPages ?? 1)}
        onPageChange={setPage}
        onRowClick={(row) => setSelected(row)}
        noInternalScroll
      />

      <SidePanel
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title="Activity Details"
        width="sm:w-[480px]"
        description={selected ? describe(selected) : ''}
      >
        {selected && (
          <>
            {changeLines(selected).length > 0 && (
              <DetailRow
                label="What changed"
                value={
                  <ul className="flex flex-col gap-1">
                    {changeLines(selected).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                }
              />
            )}
            <DetailRow
              label="When"
              value={`${formatDate(selected.createdAt)}, ${formatTime(selected.createdAt)}`}
            />
            <DetailRow label="User" value={actorName(selected)} />
            <DetailRow
              label="Role"
              value={selected.userRole ? humanise(selected.userRole) : 'Super Admin'}
            />
            <DetailRow label="Record" value={humanise(selected.resource)} />
            {selected.resourceId && <DetailRow label="Record ID" value={selected.resourceId} />}
            <DetailRow label="Action" value={humanise(selected.action)} />
            <DetailRow label="Status" value={<StatusPill status={selected.status} />} />
            {selected.failureReason && (
              <DetailRow label="Failure Reason" value={selected.failureReason} />
            )}
            <ChangesBlock label="Before" data={selected.changes?.before} />
            <ChangesBlock label="After" data={selected.changes?.after} />
            {selected.ipAddress && <DetailRow label="IP Address" value={selected.ipAddress} />}
            <DetailRow label="Log ID" value={selected.id} />
          </>
        )}
      </SidePanel>
    </>
  );
}
