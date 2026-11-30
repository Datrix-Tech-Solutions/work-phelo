import { ProgressBar } from '@/components/atoms/ProgressBar';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { donorTotals } from '@/lib/timesheetDashboard';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';

/** Rows of time and labour cost, each with a bar measured against the one with the most time. */
function TotalsList({ rows }: { rows: ReturnType<typeof donorTotals> }) {
  const most = Math.max(...rows.map((r) => r.minutes), 1);
  return (
    <ul className="flex flex-col divide-y divide-gray-100">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-1 px-1 py-2">
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="truncate text-sm font-medium text-gray-900">{row.name}</span>
            <span className="ml-auto shrink-0 text-xs font-semibold text-gray-800">
              {formatWorked(row.minutes)}
            </span>
            <span className="w-28 shrink-0 text-right text-xs text-gray-500">
              {formatMoney(row.cost)}
            </span>
          </div>
          <ProgressBar value={(row.minutes / most) * 100} showLabel={false} />
        </li>
      ))}
    </ul>
  );
}

export function DonorTotalsCard({
  totals,
  period,
}: {
  totals: ReturnType<typeof donorTotals>;
  period: string;
}) {
  return (
    <DashboardCard
      title="Time per Donor / Client"
      subtitle={period}
      isEmpty={totals.length === 0}
      emptyText="No time logged in this period."
    >
      <TotalsList rows={totals} />
    </DashboardCard>
  );
}
