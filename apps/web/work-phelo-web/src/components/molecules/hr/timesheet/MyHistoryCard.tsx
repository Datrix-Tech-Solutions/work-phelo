'use client';

import { useState } from 'react';
import {
  BadgeCheck,
  CalendarX,
  CircleCheck,
  Clock,
  Hourglass,
  ReceiptText,
  type LucideIcon,
} from 'lucide-react';
import { timeAgo } from '@/components/molecules/hr/RecentActivityList';
import { HeaderTab } from '@/components/molecules/shared/HeaderTab';
import { RecentActivity } from '@/lib/timesheetDashboard';
import { formatTimePeriod } from '@/lib/timesheetSubmission';
import { formatWorked } from '@/lib/timesheetTime';
import { cardClass, waterIconStyle } from '@/lib/utils';
import type { TimeApproval } from '@/types/timesheet';

type Tab = 'submissions' | 'activity';

interface Style {
  icon: LucideIcon;
  color: string;
}

const ACTIVITY_STYLES: Record<RecentActivity['kind'], Style> = {
  time: { icon: Clock, color: '#2a78d6' },
  invoice: { icon: ReceiptText, color: '#eda100' },
  completed: { icon: CircleCheck, color: '#1baf7a' },
};

const SUBMISSION_STYLES = {
  Pending: { icon: Hourglass, color: '#eda100', title: 'is awaiting approval' },
  Approved: { icon: BadgeCheck, color: '#1baf7a', title: 'was approved' },
  Rejected: { icon: CalendarX, color: '#e34948', title: 'was rejected' },
};

interface Row extends Style {
  id: string;
  title: React.ReactNode;
  detail: string;
  /** ISO. */
  at: string;
}

/** Rows laid out like the HR dashboard's recent activity: icon, text, how long ago. */
function Rows({ rows, emptyText }: { rows: Row[]; emptyText: string }) {
  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-gray-400">
        {emptyText}
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(({ id, icon: Icon, color, title, detail, at }) => (
        <li key={id} className="flex items-start gap-2.5">
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
            style={waterIconStyle(color)}
          >
            <Icon
              className="w-3.5 h-3.5"
              style={{ color: `color-mix(in oklab, ${color} 65%, black)` }}
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="text-xs text-gray-700">{title}</span>
            <span className="truncate text-[10px] text-gray-400">{detail}</span>
          </div>
          <span className="shrink-0 text-[10px] text-gray-400">{timeAgo(at)}</span>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  activities: RecentActivity[];
  /** The latest first. */
  submissions: TimeApproval[];
}

/**
 * Your submissions and recent activity in one card, switched by tabs, as on the HR dashboard.
 * The number still awaiting approval shows on its tab.
 */
export function MyHistoryCard({ activities, submissions }: Props) {
  const [tab, setTab] = useState<Tab>('submissions');
  const pending = submissions.filter((s) => !s.decision).length;

  const submissionRows: Row[] = submissions.map((s) => {
    const { title, ...style } = SUBMISSION_STYLES[s.decision ?? 'Pending'];
    return {
      ...style,
      id: s.id,
      title: (
        <>
          <span className="font-semibold text-gray-900">{formatTimePeriod(s)}</span> {title}
        </>
      ),
      detail: s.reason
        ? `${formatWorked(s.pendingMinutes)} · ${s.reason}`
        : `${formatWorked(s.pendingMinutes)} · ${s.frequency}`,
      at: s.decidedAt ?? s.submittedAt,
    };
  });
  const activityRows: Row[] = activities.map((a) => ({
    ...ACTIVITY_STYLES[a.kind],
    id: `${a.kind}-${a.id}`,
    title: <span className="font-semibold text-gray-900">{a.title}</span>,
    detail: a.detail,
    at: a.at,
  }));

  return (
    <div className={cardClass('flex flex-col gap-2 p-3 h-80', 'glass')}>
      <div className="flex items-center gap-4 border-b border-gray-200">
        <HeaderTab active={tab === 'submissions'} onClick={() => setTab('submissions')}>
          My Submissions
          {pending > 0 && (
            <span className="ml-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
              {pending}
            </span>
          )}
        </HeaderTab>
        <HeaderTab active={tab === 'activity'} onClick={() => setTab('activity')}>
          Recent Activity
        </HeaderTab>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'submissions' ? (
          <Rows rows={submissionRows} emptyText="Nothing submitted yet." />
        ) : (
          <Rows rows={activityRows} emptyText="No activity yet." />
        )}
      </div>
    </div>
  );
}
