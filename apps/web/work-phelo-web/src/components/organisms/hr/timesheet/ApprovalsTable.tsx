'use client';

import { useState } from 'react';
import { Settings } from 'lucide-react';
import { Avatar } from '@/components/atoms/Avatar';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { TableButton } from '@/components/atoms/TableButton';
import { DecideApprovalModal } from '@/components/organisms/hr/timesheet/DecideApprovalModal';
import { ApprovalFrequencyModal } from '@/components/organisms/hr/timesheet/ApprovalFrequencyModal';
import { Column, DataTable } from '@/components/organisms/shared/DataTable';
import { useInBrowser } from '@/hooks/hr/useInBrowser';
import { usePermission } from '@/hooks/hr/usePermission';
import { Permission } from '@/lib/permissionMap';
import { formatDate } from '@/lib/formatters';
import { formatTimePeriod } from '@/lib/timesheetSubmission';
import { formatWorked } from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';
import { useTimeApprovals } from '@/hooks/hr/useTimeApprovals';
import type { ApprovalDecision, TimeApproval } from '@/types/timesheet';

type ApprovalTab = 'pending' | 'history';

const TABS: { value: ApprovalTab; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'history', label: 'History' },
];

const DECISIONS: { value: ApprovalDecision; label: string }[] = [
  { value: 'Approved', label: 'Approved' },
  { value: 'Rejected', label: 'Rejected' },
];

const text = (value: string) => <span className="text-sm text-gray-600">{value}</span>;

const COLUMNS: Column<TimeApproval>[] = [
  {
    key: 'name',
    label: 'Name',
    width: 'minmax(200px, 1.5fr)',
    render: (r) => (
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={r.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-medium text-gray-900">{r.name}</p>
          <p className="truncate text-xs text-gray-400">{formatTimePeriod(r)}</p>
        </div>
      </div>
    ),
  },
  {
    key: 'pendingTime',
    label: 'Pending Time',
    width: 'minmax(130px, 1fr)',
    render: (r) => text(formatWorked(r.pendingMinutes)),
  },
  {
    key: 'frequency',
    label: 'Frequency',
    width: 'minmax(120px, 1fr)',
    render: (r) => text(r.frequency),
  },
  {
    key: 'submittedAt',
    label: 'Date Submitted',
    width: 'minmax(140px, 1fr)',
    render: (r) => text(formatDate(r.submittedAt)),
  },
];

const STATUS_COLUMN: Column<TimeApproval> = {
  key: 'status',
  label: 'Status',
  width: '180px',
  render: (r) => (
    <span
      className={cn(
        'text-sm font-medium',
        r.decision === 'Approved' ? 'text-green-700' : 'text-red-600',
      )}
    >
      {r.decision}
      {r.reason && (
        <span className="block truncate text-xs font-normal text-gray-500" title={r.reason}>
          {r.reason}
        </span>
      )}
    </span>
  ),
};

/** Past approvals are only for reading, and say what was decided. */
const HISTORY_COLUMNS: Column<TimeApproval>[] = [
  ...COLUMNS.map((c) => (c.key === 'pendingTime' ? { ...c, label: 'Time' } : c)),
  STATUS_COLUMN,
];

/** Time waiting for approval, and what was already decided. */
export function ApprovalsTable() {
  const [tab, setTab] = useState<ApprovalTab>('pending');
  const [search, setSearch] = useState('');
  // Narrows the history; '' shows both decisions.
  const [decisionFilter, setDecisionFilter] = useState('');
  const [settingFrequency, setSettingFrequency] = useState(false);

  // Who is signed in is only known in the browser, which decides what is offered here.
  const inBrowser = useInBrowser();
  // Seeing everyone's submitted time, and deciding on it, are separate permissions.
  const canSee = usePermission(Permission.READ_TIME_APPROVALS);
  const canDecide = usePermission(Permission.DECIDE_TIME_APPROVALS);
  const { approvals: submitted } = useTimeApprovals({ enabled: canSee });
  const approvals = submitted.filter((a) => !a.decision === (tab === 'pending'));

  // Approving and rejecting are each confirmed first, a rejection with its reason.
  const [deciding, setDeciding] = useState<{
    approval: TimeApproval;
    decision: ApprovalDecision;
  } | null>(null);
  const handleDecision = (approval: TimeApproval, decision: ApprovalDecision) =>
    setDeciding({ approval, decision });

  const pendingColumns: Column<TimeApproval>[] = [
    ...COLUMNS,
    ...(canDecide
      ? [
          {
            key: 'actions',
            label: 'Actions',
            width: '180px',
            render: (r: TimeApproval) => (
              <div className="flex items-center gap-2">
                <TableButton variant="green" onClick={() => handleDecision(r, 'Approved')}>
                  Approve
                </TableButton>
                <TableButton variant="red" onClick={() => handleDecision(r, 'Rejected')}>
                  Reject
                </TableButton>
              </div>
            ),
          },
        ]
      : []),
  ];
  const query = search.trim().toLowerCase();
  const rows = approvals.filter(
    (a) =>
      a.name.toLowerCase().includes(query) &&
      (tab === 'pending' || !decisionFilter || a.decision === decisionFilter),
  );

  if (!inBrowser) return null;
  if (!canSee) {
    return (
      <p className="py-16 text-center text-sm text-gray-400">
        You don’t have access to time sheet approvals.
      </p>
    );
  }

  return (
    <>
      <DataTable
        columns={tab === 'pending' ? pendingColumns : HISTORY_COLUMNS}
        data={rows}
        searchPlaceholder="Search by name..."
        searchValue={search}
        onSearch={setSearch}
        extraFilters={
          <>
            <SegmentedToggle value={tab} onChange={setTab} options={TABS} />
            {tab === 'history' && (
              <div className="w-40">
                <SearchSelect
                  size="sm"
                  placeholder="Status"
                  showAllOption
                  allLabel="All Statuses"
                  options={DECISIONS}
                  value={decisionFilter}
                  onChange={setDecisionFilter}
                />
              </div>
            )}
          </>
        }
        actionButton={
          canDecide
            ? {
                label: 'Set Frequency',
                onClick: () => setSettingFrequency(true),
                icon: (
                  <Settings className="w-4 h-4 shrink-0 -translate-x-4 group-hover:translate-x-0 transition-transform duration-300 ease-out" />
                ),
              }
            : undefined
        }
        emptyMessage={
          tab === 'pending'
            ? 'No time waiting for approval'
            : decisionFilter
              ? `No ${decisionFilter.toLowerCase()} time`
              : 'No approval history yet'
        }
        currentPage={1}
        totalPages={1}
        onPageChange={() => {}}
        noInternalScroll
      />
      {deciding && <DecideApprovalModal {...deciding} onClose={() => setDeciding(null)} />}
      {settingFrequency && <ApprovalFrequencyModal onClose={() => setSettingFrequency(false)} />}
    </>
  );
}
