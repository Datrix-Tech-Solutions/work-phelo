'use client';

import { useState } from 'react';
import { Pencil, Receipt, Timer, Wallet } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { ProgressBar } from '@/components/atoms/ProgressBar';
import { TableButton } from '@/components/atoms/TableButton';
import { TypeChip } from '@/components/atoms/TypeChip';
import { TRACKING_STYLES } from '@/components/molecules/hr/timesheet/BudgetMonitorCard';
import { Avatar } from '@/components/atoms/Avatar';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { BillingSetupModal } from '@/components/organisms/hr/timesheet/BillingSetupModal';
import { TrackingSetupModal } from '@/components/organisms/hr/timesheet/TrackingSetupModal';
import {
  amountToBill,
  BILLING_METHODS,
  billedRate,
  billingOf,
  fixedFeeOf,
  memberAmount,
  TRACKING_METHODS,
  trackingStatus,
} from '@/lib/programmeBilling';
import { ProgrammeSummary } from '@/lib/programmeSummary';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import { cardClass } from '@/lib/utils';
import { Programme } from '@/types/timesheet';

const money = (value: number | null) => (value === null ? '—' : formatMoney(value));

function SetupCard({
  title,
  note,
  onEdit,
  children,
}: {
  title: string;
  note?: string;
  /** Left out for those who may only look. */
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className={cardClass('flex flex-col gap-3 p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col">
          <h2 className="text-sm font-bold text-gray-900">{title}</h2>
          {note && <span className="text-xs text-gray-400">{note}</span>}
        </div>
        {onEdit && (
          <TableButton variant="blue" onClick={onEdit} aria-label={`Edit ${title}`} title="Edit">
            <Pencil className="w-3.5 h-3.5" />
          </TableButton>
        )}
      </div>
      {children}
    </section>
  );
}

interface Props {
  programme: Programme;
  summary: ProgrammeSummary;
}

/** How the time is billed and followed against its budget. Nothing is invoiced from here yet. */
export function ProgrammeBillingTab({ programme, summary }: Props) {
  const [editing, setEditing] = useState<'billing' | 'tracking' | null>(null);
  const { members, rate, minutes } = summary;
  const { method } = billingOf(programme);
  const methodInfo = BILLING_METHODS.find((m) => m.value === method);
  const tracking = trackingStatus(programme.tracking, summary);
  const trackingInfo = TRACKING_METHODS.find((m) => m.value === programme.tracking?.method);

  const canEdit = !!programme.access?.edit;

  const billed = members.filter((m) => m.minutes > 0);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SetupCard
          title="Billing Method"
          onEdit={canEdit ? () => setEditing('billing') : undefined}
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-gray-900">{methodInfo?.label}</span>
            <span className="text-sm text-gray-500">{methodInfo?.description}</span>
            {method === 'FIXED_FEE' && (
              <span className="mt-1 text-sm font-medium text-gray-800">
                Fee: {formatMoney(fixedFeeOf(programme))}
              </span>
            )}
          </div>
        </SetupCard>

        <SetupCard
          title="Budget Tracking"
          onEdit={canEdit ? () => setEditing('tracking') : undefined}
        >
          {tracking ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-gray-900">
                  {trackingInfo?.label}: {tracking.summary}
                </span>
                <TypeChip
                  label={TRACKING_STYLES[tracking.state].label}
                  color={TRACKING_STYLES[tracking.state].chip}
                />
              </div>
              <ProgressBar
                value={tracking.percent}
                showLabel={false}
                fillClassName={TRACKING_STYLES[tracking.state].bar}
              />
              <span className="text-xs text-gray-400">
                {tracking.percent}% used. Warns from {tracking.alertPercent}%.
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-gray-500">Not set up yet.</span>
              {canEdit && (
                <Button size="xs" variant="outline" onClick={() => setEditing('tracking')}>
                  Set Up Tracking
                </Button>
              )}
            </div>
          )}
        </SetupCard>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard label="Budget" value={formatMoney(programme.budget)} icon={Wallet} />
        <KpiCard
          label="Amount to Bill"
          value={formatMoney(amountToBill(programme, summary))}
          icon={Receipt}
        />
        <KpiCard label="Time Logged" value={minutes ? formatWorked(minutes) : '0h'} icon={Timer} />
      </div>

      <ActivityList
        title="Amount by Member"
        count={billed.length}
        noun={['member', 'members']}
        emptyMessage="No time logged yet"
      >
        {billed.map((member) => (
          <ActivityRow
            key={member.id}
            leading={<Avatar name={member.name} size={32} />}
            name={member.name}
            detail={member.role}
            gridClassName="grid-cols-[minmax(0,1fr)_120px_140px_140px]"
          >
            <ActivityCell label="Time Logged" value={formatWorked(member.minutes)} />
            <ActivityCell label="Rate per Hour" value={money(billedRate(method, member, rate))} />
            <ActivityCell label="Amount" value={money(memberAmount(method, member, rate))} />
          </ActivityRow>
        ))}
      </ActivityList>

      {editing === 'billing' && (
        <BillingSetupModal programme={programme} onClose={() => setEditing(null)} />
      )}
      {editing === 'tracking' && (
        <TrackingSetupModal programme={programme} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
