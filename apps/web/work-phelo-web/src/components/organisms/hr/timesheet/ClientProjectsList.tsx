import { FolderKanban } from 'lucide-react';
import { AvatarStack } from '@/components/atoms/AvatarStack';
import { ProgressBar } from '@/components/atoms/ProgressBar';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { formatDate } from '@/lib/formatters';
import { amountToBill } from '@/lib/programmeBilling';
import { ProgrammeSummary } from '@/lib/programmeSummary';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import { Programme } from '@/types/timesheet';

const date = (value: string) => (value ? formatDate(`${value}T00:00:00`) : '—');

interface Props {
  projects: { programme: Programme; summary: ProgrammeSummary }[];
  nameOf: (employeeId: string) => string;
  onOpen: (programmeId: string) => void;
}

export function ClientProjectsList({ projects, nameOf, onOpen }: Props) {
  return (
    <ActivityList
      title="Projects"
      count={projects.length}
      noun={['project', 'projects']}
      emptyMessage="No projects for this donor or client yet"
    >
      {projects.map(({ programme, summary }) => {
        const { estimatedHours, managerId } = programme;
        // Those on the team, not people who only logged time before leaving it.
        const members = summary.members
          .filter((m) => m.role !== 'Not on the team')
          .map(({ id, name }) => ({ id, name }));
        const time = summary.minutes ? formatWorked(summary.minutes) : '0h';
        return (
          <ActivityRow
            key={programme.id}
            icon={<FolderKanban className="w-4 h-4" />}
            name={programme.name}
            detail={managerId ? `Managed by ${nameOf(managerId)}` : undefined}
            onClick={() => onOpen(programme.id)}
            // Wider than other lists, so it scrolls sooner on a narrow screen.
            gridClassName="min-w-[68rem]! py-2 grid-cols-[minmax(0,1fr)_110px_100px_100px_170px_120px_120px]"
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                Members
              </span>
              {members.length > 0 ? (
                <AvatarStack people={members} size={28} max={4} />
              ) : (
                <span className="text-xs text-gray-400">—</span>
              )}
            </div>
            <ActivityCell label="Start Date" value={date(programme.startDate)} />
            <ActivityCell label="End Date" value={date(programme.endDate)} />
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                {estimatedHours > 0 ? `Time used: ${summary.timeUsed}%` : 'Time used'}
              </span>
              {estimatedHours > 0 ? (
                <ProgressBar
                  value={summary.timeUsed}
                  showLabel={false}
                  fillClassName={summary.timeUsed > 100 ? 'bg-red-500' : 'bg-brand'}
                />
              ) : (
                <span className="text-xs text-gray-700">{time} logged</span>
              )}
              {estimatedHours > 0 && (
                <span className="text-[10px] text-gray-500">
                  {time} of {estimatedHours}h
                </span>
              )}
            </div>
            <ActivityCell
              label="Budget"
              value={programme.access?.finances ? formatMoney(programme.budget) : '—'}
            />
            <ActivityCell
              label="Amount to Bill"
              value={
                programme.access?.finances ? formatMoney(amountToBill(programme, summary)) : '—'
              }
            />
          </ActivityRow>
        );
      })}
    </ActivityList>
  );
}
