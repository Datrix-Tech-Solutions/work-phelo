'use client';

import { cardClass } from '@/lib/utils';
import { useAllLeaveRequests, useLeaveBalances, useLeaveTypes } from '@/hooks/hr/useLeave';
import { useParams } from 'next/navigation';
import { TableButton } from '@/components/atoms/TableButton';
import { HeaderTab } from '@/components/molecules/shared/HeaderTab';
import { LeaveBalanceCards } from '@/components/molecules/hr/leave/LeaveBalanceCards';
import type { LeaveBalance } from '@/types/hr';

interface Props {
  employeeId: string;
  onManage?: () => void;
}

export function EmployeeLeaveBalancesSection({ employeeId, onManage }: Props) {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const { data: balancesRaw, isLoading } = useLeaveBalances(employeeId);
  const balances: LeaveBalance[] = Array.isArray(balancesRaw) ? balancesRaw : [];

  const { data: leaveTypes = [] } = useLeaveTypes(tenantSlug);
  const activeLeaveTypeIds = new Set(leaveTypes.filter((t) => t.isActive).map((t) => t.id));
  const eligible = balances.filter((b) => b.entitled > 0 && activeLeaveTypeIds.has(b.leaveTypeId));

  const { data: approved = [] } = useAllLeaveRequests('APPROVED');
  const requests = approved.filter((r) => r.employeeId === employeeId);

  if (isLoading) return null;

  return (
    <div className={cardClass('overflow-hidden')}>
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-6 pt-1">
        <HeaderTab active onClick={() => {}}>
          Leave Balances
        </HeaderTab>
        {onManage && (
          <TableButton variant="blue" onClick={onManage}>
            Manage Leave
          </TableButton>
        )}
      </div>
      <LeaveBalanceCards eligible={eligible} requests={requests} />
    </div>
  );
}
