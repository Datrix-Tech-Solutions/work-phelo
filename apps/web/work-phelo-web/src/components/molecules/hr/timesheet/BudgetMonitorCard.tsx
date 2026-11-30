import Link from 'next/link';
import { ProgressBar } from '@/components/atoms/ProgressBar';
import { TypeChip, TypeChipColor } from '@/components/atoms/TypeChip';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { TrackingState } from '@/lib/programmeBilling';
import { budgetStandings } from '@/lib/timesheetDashboard';

export const TRACKING_STYLES: Record<
  TrackingState,
  { label: string; chip: TypeChipColor; bar: string }
> = {
  ok: { label: 'On track', chip: 'green', bar: 'bg-green-500' },
  close: { label: 'Close to the limit', chip: 'amber', bar: 'bg-amber-500' },
  over: { label: 'Over the limit', chip: 'red', bar: 'bg-red-500' },
};

interface Props {
  standings: ReturnType<typeof budgetStandings>;
  projectsHref: string;
}

export function BudgetMonitorCard({ standings, projectsHref }: Props) {
  return (
    <DashboardCard
      title="Budget Monitoring"
      subtitle=""
      isEmpty={standings.length === 0}
      emptyText="No projects yet."
    >
      <ul className="flex flex-col divide-y divide-gray-100">
        {standings.map(({ programme, status, flag }) => (
          <li key={programme.id}>
            <Link
              href={`${projectsHref}/${programme.id}`}
              className="flex flex-col gap-1 rounded-lg px-1 py-2 hover:bg-gray-50"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate text-sm font-medium text-gray-900">{programme.name}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  {flag && <TypeChip label={flag} color="purple" />}
                  {status && (
                    <TypeChip
                      label={TRACKING_STYLES[status.state].label}
                      color={TRACKING_STYLES[status.state].chip}
                    />
                  )}
                </span>
              </div>
              {status ? (
                <>
                  <ProgressBar
                    value={status.percent}
                    showLabel={false}
                    fillClassName={TRACKING_STYLES[status.state].bar}
                  />
                  <span className="text-xs text-gray-500">
                    {status.summary} · {status.percent}%
                  </span>
                </>
              ) : (
                <span className="text-xs text-gray-400">No budget or tracking set</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </DashboardCard>
  );
}
