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
import { Button } from '@/components/atoms/Button';
import { Icons } from '@/components/atoms/icons';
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
import { ExportMyTimeModal } from '@/components/organisms/hr/timesheet/ExportMyTimeModal';
import { MyTimeDashboard } from '@/components/organisms/hr/timesheet/MyTimeDashboard';
import { ProgrammePanel } from '@/components/organisms/hr/timesheet/ProgrammePanel';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useInBrowser } from '@/hooks/hr/useInBrowser';
import { usePermission } from '@/hooks/hr/usePermission';
import { useTimeEntries, useTimeTotals } from '@/hooks/hr/useTimeEntries';
import { useTimeInvoices } from '@/hooks/hr/useTimeInvoices';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { Permission } from '@/lib/permissionMap';
import { pageContent, pageHeader } from '@/lib/layout';
import {
  billingTotals,
  budgetStandings,
  DashboardView,
  donorTotals,
  periodBuckets,
  projectShares,
  projectTotals,
  recentActivities,
  toTotals,
} from '@/lib/timesheetDashboard';
import {
  formatTimesheetPeriod,
  getTimesheetColumns,
  periodRange,
  shiftTimesheetDate,
  TIMESHEET_PERIOD_UNIT,
  TIMESHEET_SCOPES,
  TimesheetScope,
} from '@/lib/timesheetPeriod';
import { formatMoney, formatWorked, toDateKey, totalMinutes } from '@/lib/timesheetTime';
import { cardClass } from '@/lib/utils';

const VIEWS: { value: DashboardView; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

type Action = 'time' | 'programme' | 'client' | 'invoice';

const RECENT_ENTRIES = 10;

const QUICK_ACTIONS: QuickActionEntry<Action>[] = [
  { key: 'time', label: 'Add Time', icon: Timer, color: '#db2777', allowed: true },
  { key: 'programme', label: 'Add Programme', icon: FolderPlus, color: '#7c3aed', allowed: true },
  { key: 'client', label: 'Add Donor or Client', icon: Building2, color: '#0891b2', allowed: true },
  { key: 'invoice', label: 'Add Invoice', icon: ReceiptText, color: '#d97706', allowed: true },
];

/** The whole company's time, costs and billing under Organization, and your own under Me. */
export function TimesheetDashboard() {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  // Who is signed in is only known in the browser, which decides what is offered here.
  const inBrowser = useInBrowser();
  const canInvoice = usePermission(Permission.CREATE_TIME_INVOICE);
  // The organization's dashboard shows everyone's time, so it takes the permission to see it.
  const canSeeOrganization = usePermission(Permission.READ_TIME_ENTRIES);
  const [pickedScope, setScope] = useState<TimesheetScope>('organization');
  const scope: TimesheetScope = canSeeOrganization ? pickedScope : 'me';
  const [view, setView] = useState<DashboardView>('weekly');
  const [date, setDate] = useState(() => new Date());
  const [open, setOpen] = useState<Action | null>(null);
  const [exporting, setExporting] = useState(false);
  const { programmes } = useTimeSheetRecords();
  const invoices = useTimeInvoices();
  const { totals: allTime } = useTimeTotals();
  const { entries: logged } = useTimeEntries(periodRange(getTimesheetColumns(view, date)));
  const { entries: latest } = useTimeEntries({ latest: RECENT_ENTRIES });
  const { data: employees = [] } = useEmployeeOptions();

  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const nameOf = (employeeId: string) => names.get(employeeId) ?? 'Unknown employee';

  const period = formatTimesheetPeriod(view, date);
  const minutes = totalMinutes(logged);
  const people = new Set(logged.map((e) => e.employeeId)).size;
  const periodTime = toTotals(logged);
  const totals = projectTotals(programmes, periodTime);
  const periodCost = totals.reduce((sum, t) => sum + t.cost, 0);
  const billing = billingTotals(programmes, allTime, invoices);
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
            <div className="ml-auto flex items-center gap-3">
              {scope === 'me' && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Icons.Download className="w-4 h-4" />}
                  onClick={() => setExporting(true)}
                >
                  Export
                </Button>
              )}
              {canSeeOrganization && (
                <SegmentedToggle value={scope} onChange={setScope} options={TIMESHEET_SCOPES} />
              )}
            </div>
          </div>

          {scope === 'me' && <MyTimeDashboard view={view} date={date} />}

          {scope === 'organization' && (
            <>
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
                <ProjectPieChart
                  shares={projectShares(programmes, allTime, periodTime)}
                  period={period}
                />
                <QuickActionTiles
                  storageKey="timesheet-quick-actions"
                  entries={QUICK_ACTIONS.map((a) =>
                    a.key === 'invoice' ? { ...a, allowed: canInvoice } : a,
                  )}
                  onSelect={setOpen}
                  columns={3}
                  fillCell
                  className="min-h-40"
                />
              </div>

              <div className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                <BudgetMonitorCard
                  standings={budgetStandings(programmes, allTime)}
                  projectsHref={`/${tenantSlug}/hr/timesheet/programmes-projects`}
                />
                <DonorTotalsCard totals={donorTotals(totals)} period={period} />
                <RecentActivityCard
                  activities={recentActivities(programmes, latest, invoices, nameOf)}
                />
                <BillingSummaryCard billing={billing} invoices={invoices} />
              </div>
            </>
          )}
        </div>
      )}

      <AddTimePanel initialDate={toDateKey(date)} isOpen={open === 'time'} onClose={close} />
      {exporting && <ExportMyTimeModal onClose={() => setExporting(false)} />}
      <ProgrammePanel isOpen={open === 'programme'} onClose={close} />
      <DonorClientModal isOpen={open === 'client'} onClose={close} />
      <InvoicePanel isOpen={open === 'invoice'} onClose={close} defaultLines={[]} />
    </div>
  );
}
