'use client';

import { useState } from 'react';
import { Input } from '@/components/atoms/Input';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  TimePeriodFields,
  useTimePeriod,
} from '@/components/molecules/hr/timesheet/TimePeriodFields';
import { ReportToolbar } from '@/components/molecules/accounting/ReportToolbar';
import { SummaryChip } from '@/components/molecules/accounting/StatementBlocks';
import { Column, DataTable } from '@/components/organisms/shared/DataTable';
import { useProjectReport, useUserReport } from '@/hooks/hr/useTimeReports';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { downloadCsv } from '@/lib/downloadCsv';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import type { CostLine, ProjectReportRow, UserReportRow } from '@/types/timesheet';

type ReportKind = 'users' | 'projects';

const KINDS: { value: ReportKind; label: string }[] = [
  { value: 'users', label: 'By Member' },
  { value: 'projects', label: 'By Project' },
];

const hours = (minutes: number) => (minutes / 60).toFixed(2);
const limitText = (minutes: number, limit: number) =>
  minutes > limit ? `Over by ${hours(minutes - limit)}h` : `${hours(limit - minutes)}h left`;
const allocationText = (row: UserReportRow, projects: { id: string; name: string }[]) =>
  projects
    .filter((p) => (row.byProject[p.id] ?? 0) > 0 && row.minutes > 0)
    .map((p) => {
      const share = (row.byProject[p.id] ?? 0) / row.minutes;
      const money = (row.cost ?? []).map((l) => formatMoney(l.amount * share, l.currency));
      return [p.name, `${Math.round(share * 1000) / 10}%`, ...money].join(' ');
    })
    .join('; ');
const csvMargin = (billed: number | undefined, cost: CostLine[] | undefined) => {
  const margin = marginOf(billed, cost);
  return margin ? marginText(margin) : '';
};
const moneyText = (lines: CostLine[]) =>
  lines.map((l) => formatMoney(l.amount, l.currency)).join('; ');

/** A cost, one line for each currency; a dash when there is none or it isn't shown to you. */
function CostCell({ cost, incomplete }: { cost?: CostLine[]; incomplete?: boolean }) {
  if (!cost) return <span className="text-sm text-gray-400">–</span>;
  return (
    <div className="flex flex-col text-sm text-gray-900">
      {cost.length === 0 && <span className="text-gray-400">–</span>}
      {cost.map((line) => (
        <span key={line.currency}>{formatMoney(line.amount, line.currency)}</span>
      ))}
      {incomplete && (
        <span className="text-[11px] text-amber-600">Not everyone has a payroll group</span>
      )}
    </div>
  );
}

/** Hours worked at the member's rate; a dash when it isn't shown to you. */
function BilledCell({ billed }: { billed?: Billed }) {
  if (!billed) return <span className="text-sm text-gray-400">–</span>;
  return (
    <div className="flex flex-col text-sm text-gray-900">
      <span>{formatMoney(billed.amount)}</span>
      {billed.incomplete && (
        <span className="text-[11px] text-amber-600">Some time has no rate</span>
      )}
    </div>
  );
}

/** How far a member or project is from the hours expected of them. Nothing when no limit was set. */
function LimitCell({ minutes, limit }: { minutes: number; limit: number }) {
  if (limit <= 0) return <span className="text-sm text-gray-400">–</span>;
  const over = minutes - limit;
  return over > 0 ? (
    <span className="text-sm font-semibold text-red-600">Over by {formatWorked(over)}</span>
  ) : (
    <span className="text-sm text-green-700">
      {over === 0 ? 'On the limit' : `${formatWorked(-over)} left`}
    </span>
  );
}

/**
 * What was billed less what the time cost. Compared only when the cost is in one currency, which the
 * billed amount is taken to be in, as rates carry none.
 */
const marginOf = (billed: number | undefined, cost: CostLine[] | undefined) =>
  billed !== undefined && cost?.length === 1
    ? { amount: billed - cost[0].amount, currency: cost[0].currency }
    : undefined;

const marginText = (m: { amount: number; currency: string }) =>
  `${m.amount < 0 ? '-' : '+'}${formatMoney(Math.abs(m.amount), m.currency)}`;

function MarginCell({ billed, cost }: { billed?: Billed; cost?: CostLine[] }) {
  const margin = marginOf(billed?.amount, cost);
  if (!margin) return <span className="text-sm text-gray-400">–</span>;
  return (
    <div className="flex flex-col text-sm">
      <span className={margin.amount < 0 ? 'font-semibold text-red-600' : 'text-green-700'}>
        {marginText(margin)}
      </span>
      <span className="text-[11px] text-gray-400">
        {margin.amount < 0 ? 'Costs more than billed' : 'Billed above cost'}
        {billed?.incomplete && ' · some time has no rate'}
      </span>
    </div>
  );
}

/** Each project's share of a member's hours, and of what their time cost. */
function AllocationCell({
  row,
  projects,
  billedOn,
}: {
  row: UserReportRow;
  projects: { id: string; name: string }[];
  /** What the member's time on a project is billed at, when there is a rate and you may see it. */
  billedOn: (programmeId: string, minutes: number) => number | undefined;
}) {
  const shares = projects.filter((p) => (row.byProject[p.id] ?? 0) > 0);
  if (!row.cost || row.minutes <= 0 || shares.length === 0) {
    return <span className="text-sm text-gray-400">–</span>;
  }
  return (
    <div className="flex flex-col gap-0.5 text-sm text-gray-900">
      {shares.map((p) => {
        const share = (row.byProject[p.id] ?? 0) / row.minutes;
        const billed = billedOn(p.id, row.byProject[p.id] ?? 0);
        const margin = marginOf(
          billed,
          row.cost?.map((line) => ({ ...line, amount: line.amount * share })),
        );
        return (
          <div key={p.id}>
            <p>
              <span className="text-gray-500">{p.name}</span> · {Math.round(share * 1000) / 10}%
              {row.cost?.map((line) => ` · ${formatMoney(line.amount * share, line.currency)}`)}
            </p>
            {billed !== undefined && (
              <p className="text-[11px] text-gray-500">
                Billed {formatMoney(billed)}
                {margin && (
                  <span className={margin.amount < 0 ? 'text-red-600' : 'text-green-700'}>
                    {' · '}
                    {marginText(margin)}
                  </span>
                )}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Hours worked at a member's own rate. */
interface Billed {
  amount: number;
  /** Some of the time had no rate set for the member. */
  incomplete: boolean;
}

const time = (minutes: number) => (
  <span className="text-sm text-gray-700">{formatWorked(minutes)}</span>
);

/** Approved time by person and by project. Only approved time is counted. */
export function ReportsContent() {
  const [kind, setKind] = useState<ReportKind>('users');
  const [search, setSearch] = useState('');
  const period = useTimePeriod();
  // Hours a member, or a project, is expected to stay within in a week or a month.
  const [limitHours, setLimitHours] = useState('');
  const limitFor = period.kind === 'custom' ? 0 : Math.max(0, Number(limitHours) || 0);
  const range = period.range;
  const { from, to } = range;

  // The report is made only on Generate, from what was chosen then, so editing never refetches.
  const [applied, setApplied] = useState<{
    kind: ReportKind;
    from: string;
    to: string;
    periodLabel: string;
    /** Minutes each member or project is expected to stay within; 0 for no limit. */
    limitMinutes: number;
  } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const shownRange = { from: applied?.from ?? '', to: applied?.to ?? '' };
  const shownKind = applied?.kind ?? kind;
  const limit = applied?.limitMinutes ?? 0;

  // Rates are set on the projects, so the amounts are worked out here, and only for the projects the
  // server lets you see the finances of. By project needs each person's time, from the same report.
  const { programmes } = useTimeSheetRecords();
  const financesOf = new Map(programmes.filter((p) => p.access?.finances).map((p) => [p.id, p]));
  const users = useUserReport(shownRange, !!applied);
  const projects = useProjectReport(shownRange, applied?.kind === 'projects');
  const query = search.trim().toLowerCase();

  // The server sends cost only to those allowed it, so its presence decides the column.
  const userRows = users.report.people.filter((p) => p.name.toLowerCase().includes(query));
  const showUserCost = users.report.people.some((p) => p.cost);
  const billedOn = (employeeId: string, programmeId: string, minutes: number) => {
    const rate = financesOf.get(programmeId)?.memberRates?.[employeeId];
    return rate === undefined ? undefined : (minutes / 60) * rate;
  };
  const billedOf = (employeeId: string, byProject: Record<string, number>): Billed | undefined => {
    let seen = false;
    const billed: Billed = { amount: 0, incomplete: false };
    for (const [programmeId, minutes] of Object.entries(byProject)) {
      const programme = financesOf.get(programmeId);
      if (!programme) continue;
      seen = true;
      const rate = programme.memberRates?.[employeeId];
      if (rate === undefined) billed.incomplete = true;
      else billed.amount += (minutes / 60) * rate;
    }
    return seen ? billed : undefined;
  };
  const userBilled = new Map(
    users.report.people.map((p) => [p.employeeId, billedOf(p.employeeId, p.byProject)]),
  );
  const projectBilled = new Map<string, Billed>();
  for (const person of users.report.people) {
    for (const [programmeId, minutes] of Object.entries(person.byProject)) {
      const programme = financesOf.get(programmeId);
      if (!programme) continue;
      const billed = projectBilled.get(programmeId) ?? { amount: 0, incomplete: false };
      const rate = programme.memberRates?.[person.employeeId];
      if (rate === undefined) billed.incomplete = true;
      else billed.amount += (minutes / 60) * rate;
      projectBilled.set(programmeId, billed);
    }
  }
  const showUserBilled = [...userBilled.values()].some(Boolean);
  const projectRows = projects.rows.filter((p) => p.name.toLowerCase().includes(query));
  const showProjectCost = projects.rows.some((p) => p.cost);
  const showProjectBilled = projects.rows.some((p) => projectBilled.has(p.programmeId));

  const userColumns: Column<UserReportRow & { id: string }>[] = [
    {
      key: 'name',
      label: 'Name',
      width: 'minmax(180px, 1.5fr)',
      render: (r) => <span className="font-medium text-gray-900">{r.name}</span>,
    },
    ...users.report.projects.map((p) => ({
      key: p.id,
      label: p.name,
      width: 'minmax(120px, 1fr)',
      render: (r: UserReportRow) => time(r.byProject[p.id] ?? 0),
    })),
    {
      key: 'billable',
      label: 'Billable Hours',
      width: 'minmax(130px, 1fr)',
      render: (r) => (
        <span className="text-sm font-semibold text-gray-900">{formatWorked(r.minutes)}</span>
      ),
    },
    ...(limit > 0
      ? [
          {
            key: 'limit',
            label: 'Hours Check',
            width: 'minmax(140px, 1fr)',
            render: (r: UserReportRow) => <LimitCell minutes={r.minutes} limit={limit} />,
          },
        ]
      : []),
    ...(showUserCost
      ? [
          {
            key: 'cost',
            label: 'Cost',
            width: 'minmax(150px, 1fr)',
            render: (r: UserReportRow) => <CostCell cost={r.cost} incomplete={r.costIncomplete} />,
          },
        ]
      : []),
    ...(showUserCost
      ? [
          {
            key: 'allocation',
            label: 'Salary Allocation',
            width: 'minmax(220px, 2fr)',
            render: (r: UserReportRow) => (
              <AllocationCell
                row={r}
                projects={users.report.projects}
                billedOn={(programmeId, minutes) => billedOn(r.employeeId, programmeId, minutes)}
              />
            ),
          },
        ]
      : []),
    ...(showUserBilled
      ? [
          {
            key: 'billed',
            label: 'Billed Amount',
            width: 'minmax(150px, 1fr)',
            render: (r: UserReportRow) => <BilledCell billed={userBilled.get(r.employeeId)} />,
          },
        ]
      : []),
    ...(showUserBilled && showUserCost
      ? [
          {
            key: 'margin',
            label: 'Billed vs Cost',
            width: 'minmax(170px, 1fr)',
            render: (r: UserReportRow) => (
              <MarginCell billed={userBilled.get(r.employeeId)} cost={r.cost} />
            ),
          },
        ]
      : []),
  ];

  const projectColumns: Column<ProjectReportRow & { id: string }>[] = [
    {
      key: 'name',
      label: 'Project',
      width: 'minmax(200px, 2fr)',
      render: (r) => <span className="font-medium text-gray-900">{r.name}</span>,
    },
    {
      key: 'billable',
      label: 'Billable Hours',
      width: 'minmax(130px, 1fr)',
      render: (r) => (
        <span className="text-sm font-semibold text-gray-900">{formatWorked(r.minutes)}</span>
      ),
    },
    ...(limit > 0
      ? [
          {
            key: 'limit',
            label: 'Hours Check',
            width: 'minmax(140px, 1fr)',
            render: (r: ProjectReportRow) => <LimitCell minutes={r.minutes} limit={limit} />,
          },
        ]
      : []),
    ...(showProjectCost
      ? [
          {
            key: 'cost',
            label: 'Project Cost',
            width: 'minmax(150px, 1fr)',
            render: (r: ProjectReportRow) => (
              <CostCell cost={r.cost} incomplete={r.costIncomplete} />
            ),
          },
        ]
      : []),
    ...(showProjectBilled
      ? [
          {
            key: 'billed',
            label: 'Billed Amount',
            width: 'minmax(150px, 1fr)',
            render: (r: ProjectReportRow) => (
              <BilledCell billed={projectBilled.get(r.programmeId)} />
            ),
          },
        ]
      : []),
    ...(showProjectBilled && showProjectCost
      ? [
          {
            key: 'margin',
            label: 'Billed vs Cost',
            width: 'minmax(170px, 1fr)',
            render: (r: ProjectReportRow) => (
              <MarginCell billed={projectBilled.get(r.programmeId)} cost={r.cost} />
            ),
          },
        ]
      : []),
  ];

  // Exports are built from the same rows, so they carry nothing the server left out.
  const exportReport = () => {
    if (!applied) return;
    if (applied.kind === 'users') {
      downloadCsv(`time-by-member-${applied.from}-to-${applied.to}.csv`, [
        [
          'Name',
          ...users.report.projects.map((p) => `${p.name} (hours)`),
          'Billable hours',
          ...(limit > 0 ? ['Hours check'] : []),
          ...(showUserCost ? ['Cost', 'Salary allocation'] : []),
          ...(showUserBilled ? ['Billed amount'] : []),
          ...(showUserBilled && showUserCost ? ['Billed vs cost'] : []),
        ],
        ...userRows.map((r) => [
          r.name,
          ...users.report.projects.map((p) => hours(r.byProject[p.id] ?? 0)),
          hours(r.minutes),
          ...(limit > 0 ? [limitText(r.minutes, limit)] : []),
          ...(showUserCost
            ? [moneyText(r.cost ?? []), allocationText(r, users.report.projects)]
            : []),
          ...(showUserBilled ? [(userBilled.get(r.employeeId)?.amount ?? 0).toFixed(2)] : []),
          ...(showUserBilled && showUserCost
            ? [csvMargin(userBilled.get(r.employeeId)?.amount, r.cost)]
            : []),
        ]),
      ]);
      return;
    }
    downloadCsv(`time-by-project-${applied.from}-to-${applied.to}.csv`, [
      [
        'Project',
        'Billable hours',
        ...(limit > 0 ? ['Hours check'] : []),
        ...(showProjectCost ? ['Project cost'] : []),
        ...(showProjectBilled ? ['Billed amount'] : []),
        ...(showProjectBilled && showProjectCost ? ['Billed vs cost'] : []),
      ],
      ...projectRows.map((r) => [
        r.name,
        hours(r.minutes),
        ...(limit > 0 ? [limitText(r.minutes, limit)] : []),
        ...(showProjectCost ? [moneyText(r.cost ?? [])] : []),
        ...(showProjectBilled ? [(projectBilled.get(r.programmeId)?.amount ?? 0).toFixed(2)] : []),
        ...(showProjectBilled && showProjectCost
          ? [csvMargin(projectBilled.get(r.programmeId)?.amount, r.cost)]
          : []),
      ]),
    ]);
  };

  const generate = () => {
    setApplied({
      kind,
      from,
      to,
      periodLabel: period.label,
      limitMinutes: Math.round(limitFor * 60),
    });
    setSearch('');
    setFiltersOpen(false);
  };

  const isLoading = applied?.kind === 'users' ? users.isLoading : projects.isLoading;
  const reportReady = !!applied && !isLoading;
  const shownRows = shownKind === 'users' ? users.report.people : projects.rows;

  // What the report adds up to, for the summary. Costs stay in their own currencies.
  const totalMinutes = shownRows.reduce((sum, r) => sum + r.minutes, 0);
  const costTotals = new Map<string, number>();
  for (const row of shownRows) {
    for (const line of row.cost ?? []) {
      costTotals.set(line.currency, (costTotals.get(line.currency) ?? 0) + line.amount);
    }
  }
  const billedShown = (
    shownKind === 'users'
      ? users.report.people.map((r) => userBilled.get(r.employeeId))
      : projects.rows.map((r) => projectBilled.get(r.programmeId))
  ).filter((b): b is Billed => !!b);
  const billedTotal = billedShown.reduce((sum, b) => sum + b.amount, 0);
  const showBilledTotal = billedShown.length > 0;
  // Billed less cost over the rows where both are known and in one currency.
  const margins = (
    shownKind === 'users'
      ? users.report.people.map((r) => marginOf(userBilled.get(r.employeeId)?.amount, r.cost))
      : projects.rows.map((r) => marginOf(projectBilled.get(r.programmeId)?.amount, r.cost))
  ).filter((m): m is NonNullable<typeof m> => !!m);
  const marginCurrency = margins.every((m) => m.currency === margins[0]?.currency)
    ? margins[0]?.currency
    : undefined;
  const marginTotal = margins.reduce((sum, m) => sum + m.amount, 0);
  const costLabel = shownKind === 'users' ? 'Total cost' : 'Total project cost';

  const fields = (
    <>
      <div className="w-40">
        <SearchSelect
          label="Report"
          size="sm"
          options={KINDS}
          value={kind}
          onChange={(value) => value && setKind(value as ReportKind)}
        />
      </div>
      <TimePeriodFields period={period} />
      {period.kind !== 'custom' && (
        <div className="w-32">
          <Input
            type="number"
            min={0}
            label="Hours limit"
            className="px-2.5 py-1.5 text-sm"
            placeholder="Optional"
            value={limitHours}
            onChange={(e) => setLimitHours(e.target.value)}
          />
        </div>
      )}
    </>
  );

  const summary = applied && (
    <>
      <SummaryChip
        label="Report"
        value={KINDS.find((o) => o.value === applied.kind)?.label ?? ''}
      />
      <SummaryChip label="Period" value={applied.periodLabel} />
      {applied.limitMinutes > 0 && (
        <SummaryChip label="Hours limit" value={formatWorked(applied.limitMinutes)} />
      )}
      {reportReady && (
        <>
          <SummaryChip
            label={applied.kind === 'users' ? 'People' : 'Projects'}
            value={String(shownRows.length)}
          />
          <SummaryChip label="Billable hours" value={formatWorked(totalMinutes)} />
          {applied.limitMinutes > 0 && (
            <SummaryChip
              label="Over the limit"
              value={String(shownRows.filter((r) => r.minutes > applied.limitMinutes).length)}
            />
          )}
          {[...costTotals.entries()].map(([currency, amount]) => (
            <SummaryChip key={currency} label={costLabel} value={formatMoney(amount, currency)} />
          ))}
          {showBilledTotal && <SummaryChip label="Total billed" value={formatMoney(billedTotal)} />}
          {marginCurrency && (
            <SummaryChip
              label="Billed vs cost"
              value={marginText({ amount: marginTotal, currency: marginCurrency })}
            />
          )}
        </>
      )}
    </>
  );

  const table = {
    searchPlaceholder: shownKind === 'users' ? 'Search by name...' : 'Search by project...',
    searchValue: search,
    onSearch: setSearch,
    emptyMessage: 'No approved time in these dates',
    currentPage: 1,
    totalPages: 1,
    onPageChange: () => {},
    noInternalScroll: true,
  };

  return (
    <section className="flex flex-col gap-6">
      <ReportToolbar
        fields={fields}
        summary={summary}
        collapsed={!!applied && !filtersOpen}
        hasReport={!!applied}
        onToggle={() => setFiltersOpen((open) => !open)}
        onGenerate={generate}
        generateDisabled={!period.valid}
        generating={!!applied && isLoading}
        onDownloadCsv={exportReport}
        downloadDisabled={!reportReady}
      />

      {!applied ? (
        <p className="py-16 text-center text-sm text-gray-400">
          Choose a report and a period, then generate it.
        </p>
      ) : applied.kind === 'users' ? (
        <DataTable
          {...table}
          columns={userColumns}
          data={userRows.map((r) => ({ ...r, id: r.employeeId }))}
          isLoading={users.isLoading}
        />
      ) : (
        <DataTable
          {...table}
          columns={projectColumns}
          data={projectRows.map((r) => ({ ...r, id: r.programmeId }))}
          isLoading={projects.isLoading}
        />
      )}
    </section>
  );
}
