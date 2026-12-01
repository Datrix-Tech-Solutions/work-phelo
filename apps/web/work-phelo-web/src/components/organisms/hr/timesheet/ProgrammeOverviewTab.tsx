import { Clock, ListChecks, Receipt, Wallet } from 'lucide-react';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { Avatar } from '@/components/atoms/Avatar';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { MemberRateField } from '@/components/molecules/hr/timesheet/MemberRateField';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeInvoices } from '@/hooks/hr/useTimeInvoices';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { cn } from '@/lib/utils';
import { isActivityDone, programmeActivities } from '@/lib/programmeActivities';
import { amountToBill } from '@/lib/programmeBilling';
import { invoicedAmount } from '@/lib/programmeInvoice';
import { ProgrammeSummary } from '@/lib/programmeSummary';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import { Programme } from '@/types/timesheet';

const hoursText = (minutes: number) => (minutes ? formatWorked(minutes) : '0h');

interface Props {
  programme: Programme;
  summary: ProgrammeSummary;
}

export function ProgrammeOverviewTab({ programme, summary }: Props) {
  const { setMemberRate } = useTimeSheetRecords();
  const invoices = useTimeInvoices();
  const { save } = useSaveAction();
  const seesMoney = !!programme.access?.finances;
  const { budget, estimatedHours } = programme;
  const { minutes, rate, cost, members } = summary;
  const minutesLeft = Math.round(estimatedHours * 60) - minutes;
  const billable = amountToBill(programme, summary);
  const invoiced = invoicedAmount(invoices, programme.id);
  const activities = programmeActivities(programme);
  const completed = activities.filter((name) => isActivityDone(programme, name)).length;

  return (
    <>
      <div className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', seesMoney && 'xl:grid-cols-4')}>
        <KpiCard
          label="Spent Hours"
          value={hoursText(minutes)}
          icon={Clock}
          sub={
            estimatedHours
              ? [
                  { label: 'Total', value: `${estimatedHours}h` },
                  {
                    label: minutesLeft < 0 ? 'Over' : 'Remaining',
                    value: hoursText(Math.abs(minutesLeft)),
                  },
                ]
              : undefined
          }
          subPlacement="below"
        />
        {seesMoney && (
          <>
            <KpiCard
              label="Total Budget"
              value={formatMoney(budget)}
              icon={Wallet}
              sub={[
                { label: 'Spent', value: formatMoney(cost) },
                {
                  label: budget - cost < 0 ? 'Over' : 'Remaining',
                  value: formatMoney(Math.abs(budget - cost)),
                },
              ]}
              subPlacement="below"
            />
            <KpiCard
              label="Billable Amount"
              value={formatMoney(billable)}
              icon={Receipt}
              sub={[
                { label: 'Invoiced', value: formatMoney(invoiced) },
                { label: 'Uninvoiced', value: formatMoney(Math.max(billable - invoiced, 0)) },
              ]}
              subPlacement="below"
            />
          </>
        )}
        <KpiCard
          label="Tasks Completed"
          value={completed}
          icon={ListChecks}
          sub={[{ label: 'Out of', value: activities.length }]}
          subPlacement="below"
        />
      </div>

      <ActivityList
        title="Team"
        count={members.length}
        noun={['member', 'members']}
        emptyMessage="No one is assigned yet"
      >
        {members.map((member) => (
          <ActivityRow
            key={member.id}
            leading={<Avatar name={member.name} size={32} />}
            name={member.name}
            detail={member.role}
            gridClassName={
              seesMoney
                ? 'grid-cols-[minmax(0,1fr)_120px_220px]'
                : 'grid-cols-[minmax(0,1fr)_120px]'
            }
          >
            <ActivityCell label="Time Logged" value={formatWorked(member.minutes)} />
            {seesMoney && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                  Rate per Hour
                </span>
                <MemberRateField
                  name={member.name}
                  value={member.ownRate ?? 0}
                  defaultRate={rate}
                  readOnly={!programme.access?.edit}
                  onSave={(next) =>
                    save(
                      () => setMemberRate(programme.id, member.id, next),
                      'Failed to save the rate',
                    )
                  }
                />
              </div>
            )}
          </ActivityRow>
        ))}
      </ActivityList>
    </>
  );
}
