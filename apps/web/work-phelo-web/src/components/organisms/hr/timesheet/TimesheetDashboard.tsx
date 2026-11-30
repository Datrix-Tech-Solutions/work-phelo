'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Building2,
  Clock,
  FolderPlus,
  Gauge,
  Receipt,
  ReceiptText,
  Timer,
  Wallet,
} from 'lucide-react';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { WeekSelector } from '@/components/molecules/hr/scheduling/WeekSelector';
import { HoursChart, ProjectPieChart } from '@/components/molecules/hr/timesheet/DashboardCharts';
import { BillingSummaryCard } from '@/components/molecules/hr/timesheet/BillingSummaryCard';
import { BudgetMonitorCard } from '@/components/molecules/hr/timesheet/BudgetMonitorCard';
import { DonorTotalsCard } from '@/components/molecules/hr/timesheet/DonorTotalsCard';
import { TodayButton } from '@/components/molecules/hr/timesheet/TodayButton';
import { RecentActivityCard } from '@/components/molecules/hr/timesheet/RecentActivityCard';
import {
  QuickActionEntry,
  QuickActionTiles,
} from '@/components/molecules/marketing/QuickActionTiles';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { AddTimePanel } from '@/components/organisms/hr/timesheet/AddTimePanel';
import { DonorClientModal } from '@/components/organisms/hr/timesheet/DonorClientModal';
import { InvoicePanel } from '@/components/organisms/hr/timesheet/InvoicePanel';
import { ProgrammePanel } from '@/components/organisms/hr/timesheet/ProgrammePanel';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useInBrowser } from '@/hooks/hr/useInBrowser';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { pageContent, pageHeader } from '@/lib/layout';
import {
  billingTotals,
  budgetStandings,
  DashboardView,
  donorTotals,
  entriesInPeriod,
  periodBuckets,
  projectShares,
  projectTotals,
  recentActivities,
} from '@/lib/timesheetDashboard';
import {
  formatTimesheetPeriod,
  shiftTimesheetDate,
  TIMESHEET_PERIOD_UNIT,
} from '@/lib/timesheetPeriod';
import { formatMoney, formatWorked, toDateKey, totalMinutes } from '@/lib/timesheetTime';
import { cardClass } from '@/lib/utils';

const VIEWS: { value: DashboardView; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

type Action = 'time' | 'programme' | 'client' | 'invoice';

const QUICK_ACTIONS: QuickActionEntry<Action>[] = [
  { key: 'time', label: 'Add Time', icon: Timer, color: '#db2777', allowed: true },
  { key: 'programme', label: 'Add Programme', icon: FolderPlus, color: '#7c3aed', allowed: true },
  { key: 'client', label: 'Add Donor or Client', icon: Building2, color: '#0891b2', allowed: true },
  { key: 'invoice', label: 'Add Invoice', icon: ReceiptText, color: '#d97706', allowed: true },
];

/** The whole company's time, costs and billing. */
export function TimesheetDashboard() {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  // The records are in this browser, so the server has nothing to render them from.
  const inBrowser = useInBrowser();
  const [view, setView] = useState<DashboardView>('weekly');
  const [date, setDate] = useState(() => new Date());
  const [open, setOpen] = useState<Action | null>(null);
  const { programmes, entries, invoices } = useTimesheetData();
  const { data: employees = [] } = useEmployeeOptions();

  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const nameOf = (employeeId: string) => names.get(employeeId) ?? 'Unknown employee';

  const period = formatTimesheetPeriod(view, date);
  const logged = entriesInPeriod(entries, view, date);
  const minutes = totalMinutes(logged);
  const people = new Set(logged.map((e) => e.employeeId)).size;
  const totals = projectTotals(programmes, logged);
  const periodCost = totals.reduce((sum, t) => sum + t.cost, 0);
  const billing = billingTotals(programmes, entries, invoices);
  const budgetUsed = billing.budget ? Math.round((billing.cost / billing.budget) * 100) : 0;
  const buckets = periodBuckets(programmes, logged, view, date);
  const close = () => setOpen(null);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-bold text-gray-900">Dashboard</h1>
      </div>

      {inBrowser && (
        <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col gap-3`}>
          <div className={cardClass('flex flex-wrap items-center gap-3 px-4 py-2 shrink-0')}>
            <SegmentedToggle value={view} onChange={setView} options={VIEWS} />
            <WeekSelector
              weekStart={date}
              onPrev={() => setDate((d) => shiftTimesheetDate(view, d, -1))}
              onNext={() => setDate((d) => shiftTimesheetDate(view, d, 1))}
              unit={TIMESHEET_PERIOD_UNIT[view]}
              label={period}
            />
            <TodayButton view={view} date={date} onToday={setDate} />
          </div>

          <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Total Hours"
              value={minutes ? formatWorked(minutes) : '0h'}
              icon={Clock}
              sub={[
                { label: 'Entries', value: logged.length },
                { label: 'People', value: people },
              ]}
              subPlacement="below"
            />
            <KpiCard
              label="Labour Cost"
              value={formatMoney(periodCost)}
              icon={Wallet}
              sub={[{ label: 'All time', value: formatMoney(billing.cost) }]}
              subPlacement="below"
            />
            <KpiCard
              label="Budget Used"
              value={`${budgetUsed}%`}
              icon={Gauge}
              sub={[
                { label: 'Spent', value: formatMoney(billing.cost) },
                { label: 'Budget', value: formatMoney(billing.budget) },
              ]}
              subPlacement="below"
            />
            <KpiCard
              label="Uninvoiced"
              value={formatMoney(billing.uninvoiced)}
              icon={Receipt}
              sub={[
                { label: 'Billable', value: formatMoney(billing.billable) },
                { label: 'Invoiced', value: formatMoney(billing.invoiced) },
              ]}
              subPlacement="below"
            />
          </div>

          <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,3fr)]">
            <HoursChart buckets={buckets} period={period} />
            <ProjectPieChart shares={projectShares(programmes, entries, logged)} period={period} />
            <QuickActionTiles
              storageKey="timesheet-quick-actions"
              entries={QUICK_ACTIONS}
              onSelect={setOpen}
              columns={3}
              fillCell
              className="min-h-40"
            />
          </div>

          <div className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <BudgetMonitorCard
              standings={budgetStandings(programmes, entries)}
              projectsHref={`/${tenantSlug}/hr/timesheet/programmes-projects`}
            />
            <DonorTotalsCard totals={donorTotals(totals)} period={period} />
            <RecentActivityCard
              activities={recentActivities(programmes, entries, invoices, nameOf)}
            />
            <BillingSummaryCard billing={billing} invoices={invoices} />
          </div>
        </div>
      )}

      <AddTimePanel initialDate={toDateKey(date)} isOpen={open === 'time'} onClose={close} />
      <ProgrammePanel isOpen={open === 'programme'} onClose={close} />
      <DonorClientModal isOpen={open === 'client'} onClose={close} />
      <InvoicePanel isOpen={open === 'invoice'} onClose={close} defaultLines={[]} />
    </div>
  );
}
