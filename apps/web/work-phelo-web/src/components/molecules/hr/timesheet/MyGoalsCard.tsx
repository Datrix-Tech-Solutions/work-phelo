import { Button } from '@/components/atoms/Button';
import { ProgressBar } from '@/components/atoms/ProgressBar';
import { TypeChip, TypeChipColor } from '@/components/atoms/TypeChip';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { GoalState, GoalStatus } from '@/lib/timesheetGoals';

const STYLES: Record<GoalState, { label: string; chip: TypeChipColor; bar: string }> = {
  exceeded: { label: 'Goal exceeded', chip: 'green', bar: 'bg-green-500' },
  reached: { label: 'Goal reached', chip: 'green', bar: 'bg-green-500' },
  onTrack: { label: 'On track', chip: 'blue', bar: 'bg-blue-500' },
  behind: { label: 'Behind', chip: 'amber', bar: 'bg-amber-500' },
  offTrack: { label: 'Off track', chip: 'red', bar: 'bg-red-500' },
  dayOff: { label: 'Day off', chip: 'gray', bar: 'bg-gray-400' },
};

interface Props {
  goals: { label: string; status: GoalStatus | null }[];
  onEdit: () => void;
}

export function MyGoalsCard({ goals, onEdit }: Props) {
  return (
    <DashboardCard
      title="My Goals"
      subtitle="Today and this week"
      action={
        <Button size="xs" variant="outline" onClick={onEdit}>
          Set Goals
        </Button>
      }
    >
      <ul className="flex flex-col divide-y divide-gray-100">
        {goals.map(({ label, status }) => (
          <li key={label} className="flex flex-col gap-1 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-900">{label}</span>
              {status && (
                <TypeChip label={STYLES[status.state].label} color={STYLES[status.state].chip} />
              )}
            </div>
            {status ? (
              <>
                <ProgressBar
                  value={status.percent}
                  showLabel={false}
                  fillClassName={STYLES[status.state].bar}
                />
                <span className="text-xs text-gray-500">
                  {status.summary} · {status.percent}%
                </span>
                <span className="text-xs font-medium text-gray-700">{status.advice}</span>
              </>
            ) : (
              <span className="text-xs text-gray-400">Not set</span>
            )}
          </li>
        ))}
      </ul>
    </DashboardCard>
  );
}
