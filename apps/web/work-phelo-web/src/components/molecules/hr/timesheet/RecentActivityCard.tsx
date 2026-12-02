import { CircleCheck, Clock, LucideIcon, ReceiptText } from 'lucide-react';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { formatDate, formatTime } from '@/lib/formatters';
import { RecentActivity } from '@/lib/timesheetDashboard';

const ICONS: Record<RecentActivity['kind'], { icon: LucideIcon; className: string }> = {
  time: { icon: Clock, className: 'bg-blue-100 text-blue-600' },
  invoice: { icon: ReceiptText, className: 'bg-amber-100 text-amber-600' },
  completed: { icon: CircleCheck, className: 'bg-green-100 text-green-600' },
};

function ActivityList({ activities }: { activities: RecentActivity[] }) {
  return (
    <ul className="flex flex-col divide-y divide-gray-100">
      {activities.map((activity) => {
        const { icon: Icon, className } = ICONS[activity.kind];
        return (
          <li key={`${activity.kind}-${activity.id}`} className="flex items-start gap-3 py-2">
            <span
              className={`flex w-8 h-8 shrink-0 items-center justify-center rounded-lg ${className}`}
            >
              <Icon className="w-4 h-4" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="truncate text-sm font-medium text-gray-900">{activity.title}</span>
              <span className="truncate text-xs text-gray-500">{activity.detail}</span>
              <span className="text-[10px] text-gray-400">
                {formatDate(activity.at)}, {formatTime(activity.at)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function RecentActivityCard({ activities }: { activities: RecentActivity[] }) {
  return (
    <DashboardCard
      title="Recent Activities"
      subtitle=""
      isEmpty={activities.length === 0}
      emptyText="Nothing yet."
    >
      <ActivityList activities={activities} />
    </DashboardCard>
  );
}
