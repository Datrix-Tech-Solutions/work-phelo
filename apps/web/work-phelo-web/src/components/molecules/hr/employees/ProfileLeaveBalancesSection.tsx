'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { cardClass } from '@/lib/utils';
import { TableButton } from '@/components/atoms/TableButton';
import { HeaderTab } from '@/components/molecules/shared/HeaderTab';
import { LeaveBalanceCards } from '@/components/molecules/hr/leave/LeaveBalanceCards';
import { LeaveRequestDetailPanel } from '@/components/organisms/hr/leave/LeaveRequestDetailPanel';
import {
  useLeaveBalances,
  useLeaveTypes,
  useMyLeaveRequests,
  useLeaveRequests,
} from '@/hooks/hr/useLeave';
import { usePermission } from '@/hooks/hr/usePermission';
import { Permission } from '@/lib/permissionMap';
import type { LeaveBalance, LeaveRequest } from '@/types/hr';

function formatRange(start: string, end: string) {
  const s = new Date(start);
  const e = new Date(end);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  const startStr = s.toLocaleDateString('en-GB', sameMonth ? { day: 'numeric' } : opts);
  const endStr = e.toLocaleDateString('en-GB', { ...opts, year: 'numeric' });
  return `${startStr} – ${endStr}`;
}

interface Props {
  onSelect?: (leaveTypeId: string) => void;
}

export function ProfileLeaveBalancesSection({ onSelect }: Props) {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const router = useRouter();

  const canApproveLeave = usePermission(Permission.APPROVE_LEAVE);
  const canReadAllLeaves = usePermission(Permission.READ_ALL_LEAVES);
  const canManageLeaveTypes = usePermission(Permission.MANAGE_LEAVE_TYPES);
  const canManage = canApproveLeave || canReadAllLeaves || canManageLeaveTypes;

  const { data: balancesRaw, isLoading } = useLeaveBalances();
  const balances: LeaveBalance[] = Array.isArray(balancesRaw)
    ? balancesRaw
    : ((balancesRaw as { data?: LeaveBalance[] } | undefined)?.data ?? []);

  const { data: leaveTypes = [] } = useLeaveTypes(tenantSlug);
  const activeLeaveTypeIds = new Set(leaveTypes.filter((t) => t.isActive).map((t) => t.id));

  const { data: myRequests = [] } = useMyLeaveRequests();
  const eligible = balances.filter((b) => b.entitled > 0 && activeLeaveTypeIds.has(b.leaveTypeId));

  // Requests awaiting this user's review — only surfaced as a tab if there are any.
  const { data: pendingRaw = [] } = useLeaveRequests('PENDING', { enabled: canApproveLeave });
  const pending = (pendingRaw as LeaveRequest[]) ?? [];
  const showRequestsTab = canApproveLeave && pending.length > 0;

  const [tab, setTab] = useState<'balances' | 'requests'>('balances');
  const activeTab = showRequestsTab ? tab : 'balances';

  const [selectedRequest, setSelectedRequest] = useState<LeaveRequest | null>(null);

  if (isLoading) return null;

  return (
    <div className={cardClass('overflow-hidden')}>
      {/* Tabbed header */}
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-6 pt-1">
        <div className="flex items-center gap-4">
          <HeaderTab active={activeTab === 'balances'} onClick={() => setTab('balances')}>
            Leave Balances
          </HeaderTab>
          {showRequestsTab && (
            <HeaderTab active={activeTab === 'requests'} onClick={() => setTab('requests')}>
              Requests
              <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1.5 text-[11px] font-bold leading-none text-white">
                {pending.length}
              </span>
            </HeaderTab>
          )}
        </div>
        {canManage && (
          <TableButton variant="blue" onClick={() => router.push(`/${tenantSlug}/hr/leave`)}>
            Manage
          </TableButton>
        )}
      </div>

      {activeTab === 'balances' ? (
        <LeaveBalanceCards eligible={eligible} requests={myRequests} onSelect={onSelect} />
      ) : (
        <div className="flex flex-wrap gap-2.5 px-6 py-4">
          {pending.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedRequest(r)}
              className="text-left flex items-center gap-4 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white transition-all hover:border-brand/30 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{r.employeeName}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {r.leaveTypeName} · {r.totalDays} day{r.totalDays !== 1 ? 's' : ''}
                </p>
              </div>
              <p className="text-xs font-medium text-gray-600 shrink-0 whitespace-nowrap">
                {formatRange(r.startDate, r.endDate)}
              </p>
            </button>
          ))}
        </div>
      )}

      <LeaveRequestDetailPanel
        isOpen={!!selectedRequest}
        onClose={() => setSelectedRequest(null)}
        tenantSlug={tenantSlug}
        request={selectedRequest}
        canReview={canApproveLeave}
      />
    </div>
  );
}
