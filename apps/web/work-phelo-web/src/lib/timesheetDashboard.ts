import { DEFAULT_ALERT_PERCENT, amountToBill, trackingStatus } from '@/lib/programmeBilling';
import { invoicedAmount, invoiceTotal } from '@/lib/programmeInvoice';
import { summariseProgramme } from '@/lib/programmeSummary';
import { getTimesheetColumns, TimesheetView } from '@/lib/timesheetPeriod';
import {
  formatMoney,
  formatWorked,
  toDateKey,
  toMinutes,
  workedMinutes,
} from '@/lib/timesheetTime';
import type { Invoice, Programme, TimeEntry } from '@/types/timesheet';

export type DashboardView = Exclude<TimesheetView, 'yearly'>;

const ENDING_SOON_DAYS = 14;

/** The entries worked within the day, week or month shown. */
export function entriesInPeriod(entries: TimeEntry[], view: DashboardView, date: Date) {
  const days = new Set(getTimesheetColumns(view, date).map((c) => c.key));
  return entries.filter((e) => days.has(e.date));
}

/** Minutes on each project among shares of time, most first. */
function byProject(programmes: Programme[], shares: { programmeId: string; minutes: number }[]) {
  const totals = new Map<string, number>();
  for (const { programmeId, minutes } of shares) {
    if (minutes > 0) totals.set(programmeId, (totals.get(programmeId) ?? 0) + minutes);
  }
  return [...totals.entries()]
    .map(([id, minutes]) => ({
      name: programmes.find((p) => p.id === id)?.name ?? 'Unknown project',
      minutes,
    }))
    .sort((a, b) => b.minutes - a.minutes);
}

/**
 * The chart's bars: the hours of the day for a single day, otherwise one per day. Each carries its
 * time by project.
 */
export function periodBuckets(
  programmes: Programme[],
  entries: TimeEntry[],
  view: DashboardView,
  date: Date,
) {
  const bucket = (
    label: string,
    detail: string,
    shares: { programmeId: string; minutes: number }[],
  ) => ({
    label,
    detail,
    minutes: shares.reduce((sum, s) => sum + s.minutes, 0),
    projects: byProject(programmes, shares),
  });

  if (view === 'daily') {
    // Office hours at least, stretched to cover any time worked outside them.
    const first = Math.min(8, ...entries.map((e) => Math.floor(toMinutes(e.startTime) / 60)));
    const last = Math.max(17, ...entries.map((e) => Math.ceil(toMinutes(e.endTime) / 60)));
    return Array.from({ length: last - first }, (_, i) => {
      const start = (first + i) * 60;
      const label = `${String(first + i).padStart(2, '0')}:00`;
      // The part of each entry that falls within this hour.
      const shares = entries.map((e) => ({
        programmeId: e.programmeId,
        minutes: Math.max(
          0,
          Math.min(toMinutes(e.endTime), start + 60) - Math.max(toMinutes(e.startTime), start),
        ),
      }));
      return bucket(label, label, shares);
    });
  }

  return getTimesheetColumns(view, date).map((column) =>
    bucket(
      view === 'monthly' ? String(Number(column.key.slice(8))) : column.label,
      new Date(`${column.key}T00:00:00`).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
      entries
        .filter((e) => e.date === column.key)
        .map((e) => ({ programmeId: e.programmeId, minutes: workedMinutes(e) })),
    ),
  );
}

/** Time and its cost on each project that has any among `entries`, most time first. */
export function projectTotals(programmes: Programme[], entries: TimeEntry[]) {
  return programmes
    .map((programme) => {
      const own = entries.filter((e) => e.programmeId === programme.id);
      // Names aren't needed for the totals.
      const { minutes, cost } = summariseProgramme(programme, own, () => '');
      return { programme, minutes, cost };
    })
    .filter((row) => row.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}

export function donorTotals(rows: ReturnType<typeof projectTotals>) {
  const donors = new Map<string, { id: string; name: string; minutes: number; cost: number }>();
  for (const { programme, minutes, cost } of rows) {
    const id = programme.donor?.id ?? 'none';
    const donor = donors.get(id) ?? {
      id,
      name: programme.donor?.name ?? 'No donor / client',
      minutes: 0,
      cost: 0,
    };
    donors.set(id, { ...donor, minutes: donor.minutes + minutes, cost: donor.cost + cost });
  }
  return [...donors.values()].sort((a, b) => b.minutes - a.minutes);
}

const NAMED_PROJECTS = 5;

/** Time and labour cost by activity among entries. Names differing only in case are one. */
function activityShares(programmes: Programme[], entries: TimeEntry[]) {
  const activities = new Map<string, { name: string; minutes: number; cost: number }>();
  for (const entry of entries) {
    const name = entry.activity.trim() || 'No activity given';
    const key = name.toLowerCase();
    const row = activities.get(key) ?? { name, minutes: 0, cost: 0 };
    activities.set(key, {
      ...row,
      minutes: row.minutes + workedMinutes(entry),
      cost: row.cost + entryCost(programmes, entry),
    });
  }
  return [...activities.values()];
}

/** What an entry's time costs at its member's rate on that project. */
function entryCost(programmes: Programme[], entry: TimeEntry): number {
  const programme = programmes.find((p) => p.id === entry.programmeId);
  // Names aren't needed for the cost.
  return programme ? summariseProgramme(programme, [entry], () => '').cost : 0;
}

/**
 * Each project's time and cost for the pie, with its activities. The projects named are the ones with
 * the most time overall, each keeping its place (and so its colour) whatever period or measure is
 * shown; the rest are "Other". `entries` are the period's.
 */
export function projectShares(
  programmes: Programme[],
  allEntries: TimeEntry[],
  entries: TimeEntry[],
) {
  const totals = projectTotals(programmes, entries);
  const named = projectTotals(programmes, allEntries).slice(0, NAMED_PROJECTS);
  const namedIds = new Set(named.map((n) => n.programme.id));
  const rows = named.map(({ programme }, slot) => {
    const shown = totals.find((t) => t.programme.id === programme.id);
    return {
      name: programme.name,
      slot,
      minutes: shown?.minutes ?? 0,
      cost: shown?.cost ?? 0,
      activities: activityShares(
        programmes,
        entries.filter((e) => e.programmeId === programme.id),
      ),
    };
  });
  const rest = totals.filter((t) => !namedIds.has(t.programme.id));
  const restIds = new Set(rest.map((t) => t.programme.id));
  const other = {
    name: 'Other',
    slot: NAMED_PROJECTS,
    minutes: rest.reduce((sum, t) => sum + t.minutes, 0),
    cost: rest.reduce((sum, t) => sum + t.cost, 0),
    activities: activityShares(
      programmes,
      entries.filter((e) => restIds.has(e.programmeId)),
    ),
  };
  return [...rows, other];
}

/** A note on a project whose end date has passed or is near. */
function endDateFlag(endDate: string): string | undefined {
  if (!endDate) return undefined;
  const today = new Date(`${toDateKey(new Date())}T00:00:00`);
  const days = Math.round(
    (new Date(`${endDate}T00:00:00`).getTime() - today.getTime()) / 86_400_000,
  );
  if (days < 0) return 'Past end date';
  if (days === 0) return 'Ends today';
  return days <= ENDING_SOON_DAYS ? `Ends in ${days} day${days === 1 ? '' : 's'}` : undefined;
}

/**
 * Every project's standing against its tracking set-up, or its cost against the budget when it has
 * none, the nearest to its limit first. Counts all time, whatever period is shown.
 */
export function budgetStandings(programmes: Programme[], entries: TimeEntry[]) {
  return programmes
    .filter((p) => !p.archived)
    .map((programme) => {
      const summary = summariseProgramme(
        programme,
        entries.filter((e) => e.programmeId === programme.id),
        () => '',
      );
      const status = trackingStatus(
        programme.tracking ?? {
          method: 'COST',
          hours: programme.estimatedHours,
          cost: programme.budget,
          alertPercent: DEFAULT_ALERT_PERCENT,
        },
        summary,
      );
      return { programme, status, flag: endDateFlag(programme.endDate) };
    })
    .sort((a, b) => (b.status?.percent ?? -1) - (a.status?.percent ?? -1));
}

/** All-time cost and billing across the projects. */
export function billingTotals(programmes: Programme[], entries: TimeEntry[], invoices: Invoice[]) {
  const projects = programmes.map((programme) => {
    const summary = summariseProgramme(
      programme,
      entries.filter((e) => e.programmeId === programme.id),
      () => '',
    );
    const billable = amountToBill(programme, summary);
    const invoiced = invoicedAmount(invoices, programme.id);
    // Invoicing one project beyond its billable amount doesn't cover another.
    const uninvoiced = Math.max(billable - invoiced, 0);
    return { programme, cost: summary.cost, billable, invoiced, uninvoiced };
  });
  const sum = (key: 'cost' | 'billable' | 'invoiced' | 'uninvoiced') =>
    projects.reduce((total, p) => total + p[key], 0);

  const clients = new Map<string, { id: string; name: string; amount: number }>();
  for (const { programme, uninvoiced } of projects) {
    if (!programme.donor || uninvoiced <= 0) continue;
    const client = clients.get(programme.donor.id) ?? { ...programme.donor, amount: 0 };
    clients.set(client.id, { ...client, amount: client.amount + uninvoiced });
  }

  return {
    cost: sum('cost'),
    budget: programmes.reduce((total, p) => total + p.budget, 0),
    billable: sum('billable'),
    invoiced: sum('invoiced'),
    uninvoiced: sum('uninvoiced'),
    uninvoicedByClient: [...clients.values()].sort((a, b) => b.amount - a.amount),
  };
}

export interface RecentActivity {
  id: string;
  kind: 'time' | 'invoice' | 'completed';
  title: string;
  detail: string;
  /** ISO. */
  at: string;
}

/** What was done most recently. Records saved before their time was kept are left out. */
export function recentActivities(
  programmes: Programme[],
  entries: TimeEntry[],
  invoices: Invoice[],
  nameOf: (employeeId: string) => string,
  limit = 10,
): RecentActivity[] {
  const projectName = (id: string) => programmes.find((p) => p.id === id)?.name ?? 'A project';

  const time = entries.flatMap((e): RecentActivity[] =>
    e.createdAt
      ? [
          {
            id: e.id,
            kind: 'time',
            title: `${nameOf(e.employeeId)} logged ${formatWorked(workedMinutes(e))}`,
            detail: [projectName(e.programmeId), e.activity].filter(Boolean).join(' · '),
            at: e.createdAt,
          },
        ]
      : [],
  );
  const invoiced = invoices.flatMap((i): RecentActivity[] =>
    i.createdAt
      ? [
          {
            id: i.id,
            kind: 'invoice',
            title: `Invoice ${i.number} created`,
            detail: `${i.client.name} · ${formatMoney(invoiceTotal(i.lines), i.currency)}`,
            at: i.createdAt,
          },
        ]
      : [],
  );
  const completed = programmes.flatMap((p) =>
    (p.completedActivities ?? []).flatMap((name): RecentActivity[] => {
      const at = p.activityCompletedAt?.[name.toLowerCase()];
      return at
        ? [
            {
              id: `${p.id}-${name}`,
              kind: 'completed',
              title: `${name} completed`,
              detail: p.name,
              at,
            },
          ]
        : [];
    }),
  );

  return [...time, ...invoiced, ...completed]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}
