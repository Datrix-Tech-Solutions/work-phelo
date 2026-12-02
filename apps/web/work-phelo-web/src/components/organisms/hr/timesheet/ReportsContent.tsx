'use client';

import { useState } from 'react';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  TimePeriodFields,
  useTimePeriod,
} from '@/components/molecules/hr/timesheet/TimePeriodFields';
import { ReportToolbar } from '@/components/molecules/accounting/ReportToolbar';
import { SummaryChip } from '@/components/molecules/accounting/StatementBlocks';
import { Column, DataTable } from '@/components/organisms/shared/DataTable';
import { useProjectReport, useUserReport } from '@/hooks/hr/useTimeReports';
import { downloadCsv } from '@/lib/downloadCsv';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import type { CostLine, ProjectReportRow, UserReportRow } from '@/types/timesheet';

type ReportKind = 'users' | 'projects';

const KINDS: { value: ReportKind; label: string }[] = [
  { value: 'users', label: 'By Member' },
  { value: 'projects', label: 'By Project' },
];

const hours = (minutes: number) => (minutes / 60).toFixed(2);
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

const time = (minutes: number) => (
  <span className="text-sm text-gray-700">{formatWorked(minutes)}</span>
);

/** Approved time by person and by project. Only approved time is counted. */
export function ReportsContent() {
  const [kind, setKind] = useState<ReportKind>('users');
  const [search, setSearch] = useState('');
  const period = useTimePeriod();
  const range = period.range;
  const { from, to } = range;

  // The report is made only on Generate, from what was chosen then, so editing never refetches.
  const [applied, setApplied] = useState<{
    kind: ReportKind;
    from: string;
    to: string;
    periodLabel: string;
  } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const shownRange = { from: applied?.from ?? '', to: applied?.to ?? '' };
  const shownKind = applied?.kind ?? kind;

  const users = useUserReport(shownRange, applied?.kind === 'users');
  const projects = useProjectReport(shownRange, applied?.kind === 'projects');
  const query = search.trim().toLowerCase();

  // The server sends cost only to those allowed it, so its presence decides the column.
  const userRows = users.report.people.filter((p) => p.name.toLowerCase().includes(query));
  const showUserCost = users.report.people.some((p) => p.cost);
  const projectRows = projects.rows.filter((p) => p.name.toLowerCase().includes(query));
  const showProjectCost = projects.rows.some((p) => p.cost);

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
          ...(showUserCost ? ['Cost'] : []),
        ],
        ...userRows.map((r) => [
          r.name,
          ...users.report.projects.map((p) => hours(r.byProject[p.id] ?? 0)),
          hours(r.minutes),
          ...(showUserCost ? [moneyText(r.cost ?? [])] : []),
        ]),
      ]);
      return;
    }
    downloadCsv(`time-by-project-${applied.from}-to-${applied.to}.csv`, [
      ['Project', 'Billable hours', ...(showProjectCost ? ['Project cost'] : [])],
      ...projectRows.map((r) => [
        r.name,
        hours(r.minutes),
        ...(showProjectCost ? [moneyText(r.cost ?? [])] : []),
      ]),
    ]);
  };

  const generate = () => {
    setApplied({ kind, from, to, periodLabel: period.label });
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
    </>
  );

  const summary = applied && (
    <>
      <SummaryChip
        label="Report"
        value={KINDS.find((o) => o.value === applied.kind)?.label ?? ''}
      />
      <SummaryChip label="Period" value={applied.periodLabel} />
      {reportReady && (
        <>
          <SummaryChip
            label={applied.kind === 'users' ? 'People' : 'Projects'}
            value={String(shownRows.length)}
          />
          <SummaryChip label="Billable hours" value={formatWorked(totalMinutes)} />
          {[...costTotals.entries()].map(([currency, amount]) => (
            <SummaryChip key={currency} label={costLabel} value={formatMoney(amount, currency)} />
          ))}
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
