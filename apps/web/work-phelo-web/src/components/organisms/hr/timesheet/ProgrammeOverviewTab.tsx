import { Clock, ListChecks, Receipt, Wallet } from 'lucide-react';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { Avatar } from '@/components/atoms/Avatar';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { MemberRateField } from '@/components/molecules/hr/timesheet/MemberRateField';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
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
  const { entries, invoices, setMemberRate } = useTimesheetData();
  const { budget, estimatedHours } = programme;
  const { minutes, rate, cost, members } = summary;
  const minutesLeft = Math.round(estimatedHours * 60) - minutes;
  const billable = amountToBill(programme, summary);
  const invoiced = invoicedAmount(invoices, programme.id);
  const activities = programmeActivities(
    programme,
    entries.filter((e) => e.programmeId === programme.id),
  );
  const completed = activities.filter((name) => isActivityDone(programme, name)).length;

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
            gridClassName="grid-cols-[minmax(0,1fr)_120px_220px]"
          >
            <ActivityCell label="Time Logged" value={formatWorked(member.minutes)} />
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                Rate per Hour
              </span>
              <MemberRateField
                name={member.name}
                value={member.ownRate ?? 0}
                defaultRate={rate}
                onSave={(next) => setMemberRate(programme.id, member.id, next)}
              />
            </div>
          </ActivityRow>
        ))}
      </ActivityList>
    </>
  );
}
