'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  CalendarCheck,
  CalendarDays,
  Clock,
  Flame,
  FolderKanban,
  Gauge,
  Hourglass,
  Send,
  Timer,
  TriangleAlert,
} from 'lucide-react';
import { addDays } from '@/components/molecules/hr/scheduling/WeekSelector';
import { HoursChart, ProjectPieChart } from '@/components/molecules/hr/timesheet/DashboardCharts';
import { MyGoalsCard } from '@/components/molecules/hr/timesheet/MyGoalsCard';
import { MyHistoryCard } from '@/components/molecules/hr/timesheet/MyHistoryCard';
import {
  QuickActionEntry,
  QuickActionTiles,
} from '@/components/molecules/marketing/QuickActionTiles';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { AddTimePanel } from '@/components/organisms/hr/timesheet/AddTimePanel';
import { QuickLogCard } from '@/components/organisms/hr/timesheet/QuickLogCard';
import { SubmitTimesheetModal } from '@/components/organisms/hr/timesheet/SubmitTimesheetButton';
import { TimeGoalsModal } from '@/components/organisms/hr/timesheet/TimeGoalsModal';
import { useNow } from '@/hooks/useNow';
import { useMyProfile } from '@/hooks/hr/useEmployees';
import { useTimeEntries } from '@/hooks/hr/useTimeEntries';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import {
  DashboardView,
  periodBuckets,
  projectShares,
  recentActivities,
  toTotals,
} from '@/lib/timesheetDashboard';
import {
  dailyGoalStatus,
  DEFAULT_GOALS,
  isWeekBehind,
  goalStreak,
  STREAK_DAYS,
  weeklyGoalStatus,
} from '@/lib/timesheetGoals';
import { formatTimesheetPeriod, getTimesheetColumns, periodRange } from '@/lib/timesheetPeriod';
import { formatWorked, toDateKey, totalMinutes } from '@/lib/timesheetTime';
import { cardClass, cn } from '@/lib/utils';
import { useTimeApprovals } from '@/hooks/hr/useTimeApprovals';
import { useTimesheetGoalsStore } from '@/store/timesheetGoals.store';

type Action = 'time' | 'submit' | 'goals' | 'timesheet' | 'programmes';

const QUICK_ACTIONS: QuickActionEntry<Action>[] = [
  { key: 'time', label: 'Add Time', icon: Timer, color: '#db2777', allowed: true },
  { key: 'submit', label: 'Submit Timesheet', icon: Send, color: '#16a34a', allowed: true },
  { key: 'goals', label: 'Set Goals', icon: Gauge, color: '#d97706', allowed: true },
  { key: 'timesheet', label: 'My Timesheet', icon: CalendarDays, color: '#0891b2', allowed: true },
  { key: 'programmes', label: 'Programmes', icon: FolderKanban, color: '#7c3aed', allowed: true },
];

/** How far back time is read to count a streak. */
const STREAK_HISTORY_DAYS = 90;
const RECENT_ENTRIES = 10;

const worked = (minutes: number) => (minutes ? formatWorked(minutes) : '0h');

function Notice({
  icon: Icon,
  className,
  children,
}: {
  icon: typeof Flame;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(cardClass('flex shrink-0 items-center gap-3 px-4 py-2.5'), className)}
    >
      <Icon className="w-5 h-5 shrink-0" />
      <p className="text-sm font-medium">{children}</p>
    </div>
  );
}

interface Props {
  /** The period the charts cover. Goals and reminders are always about today and this week. */
  view: DashboardView;
  date: Date;
}

/** Your own time: what to fill in, how you stand against your goals, and what was submitted. */
export function MyTimeDashboard({ view, date }: Props) {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const router = useRouter();
  const [open, setOpen] = useState<Action | null>(null);
  const { programmes } = useTimeSheetRecords();
  const { data: me, isLoading: meLoading } = useMyProfile();
  const { approvals: submissions } = useTimeApprovals({ mine: true });
  const goals = useTimesheetGoalsStore((s) => (me ? s.goals[me.id] : undefined)) ?? DEFAULT_GOALS;

  const today = useNow();
  const todayKey = toDateKey(today);
  const week = periodRange(getTimesheetColumns('weekly', today));
  const shown = periodRange(getTimesheetColumns(view, date));
  const { entries: history } = useTimeEntries(
    {
      from: toDateKey(addDays(today, -STREAK_HISTORY_DAYS)),
      to: week.to,
      employeeId: me?.id,
    },
    !!me,
  );
  const { entries: logged } = useTimeEntries({ ...shown, employeeId: me?.id }, !!me);
  const { entries: latest } = useTimeEntries({ latest: RECENT_ENTRIES, employeeId: me?.id }, !!me);

  if (!me) {
    return meLoading ? null : (
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
        Your account isn’t linked to an employee record, so there is no personal time to show.
      </p>
    );
  }

  const todayEntries = history.filter((e) => e.date === todayKey);
  const weekEntries = history.filter((e) => e.date >= week.from && e.date <= week.to);
  const todayMinutes = totalMinutes(todayEntries);
  const weekMinutes = totalMinutes(weekEntries);
  const daily = dailyGoalStatus(todayMinutes, goals, today);
  const weekly = weeklyGoalStatus(weekMinutes, goals, today);
  const streak = goalStreak(history, today, goals);

  const pending = submissions.filter((s) => !s.decision);
  const rejected = submissions.filter((s) => s.decision === 'Rejected').length;

  const mine = programmes.filter(
    (p) => !p.archived && (p.managerId === me.id || p.memberIds.includes(me.id)),
  );
  const period = formatTimesheetPeriod(view, date);
  const close = () => setOpen(null);

  const select = (action: Action) => {
    const base = `/${tenantSlug}/hr/timesheet`;
    if (action === 'timesheet') router.push(`${base}/timesheets`);
    else if (action === 'programmes') router.push(`${base}/programmes-projects`);
    else setOpen(action);
  };

  return (
    <>
      {isWeekBehind(today, weekly) && (
        <Notice icon={TriangleAlert} className="text-amber-700">
          The week is almost over. Kindly update your time if you haven’t.
        </Notice>
      )}
      {streak >= STREAK_DAYS && (
        <Notice icon={Flame} className="text-orange-600">
          You’re on a streak! {streak} days in a row
          {goals.dailyHours > 0 ? ' hitting your daily goal.' : ' with your time filled in.'}
        </Notice>
      )}

      <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Today"
          value={worked(todayMinutes)}
          icon={Clock}
          sub={[{ label: 'Goal', value: goals.dailyHours ? `${goals.dailyHours}h` : 'Not set' }]}
          subPlacement="below"
        />
        <KpiCard
          label="This Week"
          value={worked(weekMinutes)}
          icon={CalendarCheck}
          sub={[{ label: 'Goal', value: goals.weeklyHours ? `${goals.weeklyHours}h` : 'Not set' }]}
          subPlacement="below"
        />
        <KpiCard
          label="Streak"
          value={`${streak} day${streak === 1 ? '' : 's'}`}
          icon={Flame}
          sub={[{ label: 'Projects', value: mine.length }]}
          subPlacement="below"
        />
        <KpiCard
          label="Awaiting Approval"
          value={worked(pending.reduce((sum, s) => sum + s.pendingMinutes, 0))}
          icon={Hourglass}
          sub={[
            { label: 'Submissions', value: pending.length },
            { label: 'Rejected', value: rejected },
          ]}
          subPlacement="below"
        />
      </div>

      <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)]">
        <QuickLogCard
          employeeId={me.id}
          date={todayKey}
          programmes={mine}
          allProgrammes={programmes}
          logged={todayEntries}
        />
        <MyGoalsCard
          goals={[
            { label: 'Daily', status: daily },
            { label: 'Weekly', status: weekly },
          ]}
          onEdit={() => setOpen('goals')}
        />
        <QuickActionTiles
          storageKey="timesheet-my-quick-actions"
          entries={QUICK_ACTIONS}
          onSelect={select}
          columns={3}
          fillCell
          className="min-h-40"
        />
      </div>

      <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,3fr)]">
        <HoursChart buckets={periodBuckets(programmes, logged, view, date)} period={period} />
        <ProjectPieChart
          shares={projectShares(programmes, toTotals(history), toTotals(logged))}
          period={period}
          timeOnly
        />
        <MyHistoryCard
          submissions={submissions}
          // Completed activities are the whole team's, so only your time is listed.
          activities={recentActivities(
            programmes.map((p) => ({ ...p, completedActivities: [] })),
            latest,
            [],
            () => 'You',
          )}
        />
      </div>

      <AddTimePanel initialDate={todayKey} isOpen={open === 'time'} onClose={close} />
      {open === 'goals' && <TimeGoalsModal employeeId={me.id} onClose={close} />}
      {open === 'submit' && <SubmitTimesheetModal employee={me} shown={shown} onClose={close} />}
    </>
  );
}
