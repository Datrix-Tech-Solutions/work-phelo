'use client';

import { useMemo, useState } from 'react';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { ReportToolbar } from '@/components/molecules/accounting/ReportToolbar';
import { SummaryChip } from '@/components/molecules/accounting/StatementBlocks';
import { useBudgetComparison, useBudgets, useTenant } from '@/hooks';
import { useReportLetterhead } from '@/hooks/accounting/useReportLetterhead';
import { useToast } from '@/hooks/useToast';
import {
  buildBudgetReportRows,
  exportBudgetReportCsv,
  exportBudgetReportPdf,
  formatAmount,
  formatVariance,
  periodLabel,
  type BudgetReportCell,
  type BudgetReportExport,
} from '@/lib/accounting/budgetReportExport';
import { extractError } from '@/lib/extractError';
import { formatDateRange } from '@/lib/formatters';
import { cardClass, cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type PeriodCount = '3' | '6' | '12';

const PERIOD_OPTIONS: { label: string; value: PeriodCount }[] = [
  { label: 'Last 3', value: '3' },
  { label: 'Last 6', value: '6' },
  { label: 'Last 12', value: '12' },
];

type AppliedFilters = { budgetId: string; budgetName: string; periods: PeriodCount };

function Amount({ value }: { value: number | null }) {
  return value === null ? (
    <span className="text-gray-300">—</span>
  ) : (
    <span>{formatAmount(value)}</span>
  );
}

function Variance({ cell }: { cell: BudgetReportCell }) {
  if (cell.variance === null) return <span className="text-gray-300">—</span>;
  return (
    <span className={cell.favorable ? 'text-green-600' : 'text-red-600'}>
      {formatVariance(cell.variance)}
    </span>
  );
}

export function BudgetReportView() {
  const toast = useToast();
  const loadLetterhead = useReportLetterhead();
  const tenantId = useAuthStore((state) => state.user?.tenantId ?? '');
  const { data: tenant } = useTenant(tenantId);
  const { data: budgets = [], isLoading: budgetsLoading } = useBudgets();

  const [budgetId, setBudgetId] = useState('');
  const [periods, setPeriods] = useState<PeriodCount>('6');
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);
  // Filters are only applied on Generate, so editing a field never refetches on its own.
  const [applied, setApplied] = useState<AppliedFilters | null>(null);

  const budgetOptions = useMemo(
    () =>
      budgets.map((b) => ({
        value: b.id,
        label: `${b.name} · ${formatDateRange(b.startDate, b.endDate)}`,
      })),
    [budgets],
  );

  const report = useBudgetComparison(applied?.budgetId, Number(applied?.periods ?? 6), !!applied);
  const data = report.data;
  const rows = useMemo(() => (data ? buildBudgetReportRows(data) : []), [data]);
  const labels = useMemo(
    () => data?.periods.map((p) => periodLabel(p.startDate, p.endDate)) ?? [],
    [data],
  );

  const generate = () => {
    const budget = budgets.find((b) => b.id === budgetId);
    if (!budget) return;
    setFiltersOpen(false);
    setApplied({ budgetId, budgetName: budget.name, periods });
  };

  const collapsed = applied !== null && !filtersOpen;
  const reportReady = applied !== null && !!data && !report.isFetching && !report.isError;
  const rangeText =
    data && data.periods.length > 0
      ? `${periodLabel(data.periods[0].startDate, data.periods[0].endDate)} – ${periodLabel(
          data.periods[data.periods.length - 1].startDate,
          data.periods[data.periods.length - 1].endDate,
        )}`
      : '';

  const buildExport = (): BudgetReportExport | null => {
    if (!applied || !data) return null;
    return {
      title: 'Budget Report',
      companyName: tenant?.name ?? '',
      metaLines: [
        applied.budgetName,
        `${data.periods.length} ${data.periods.length === 1 ? 'period' : 'periods'} · ${rangeText}`,
        `Amounts in ${data.currency}`,
      ],
      periodLabels: labels,
      rows,
      filename: `budget-report-${applied.budgetName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    };
  };

  const downloadCsv = () => {
    const payload = buildExport();
    if (payload) exportBudgetReportCsv(payload);
  };

  const downloadPdf = async () => {
    const payload = buildExport();
    if (!payload) return;
    setPdfBusy(true);
    try {
      await exportBudgetReportPdf(payload, await loadLetterhead());
    } catch (error) {
      console.error('Failed to generate report PDF', error);
      toast.error('Could not generate the PDF. Please try again.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <ReportToolbar
        fields={
          <>
            <div className="w-80">
              <SearchSelect
                label="Budget"
                placeholder={budgetsLoading ? 'Loading budgets…' : 'Select a budget'}
                options={budgetOptions}
                value={budgetId}
                onChange={setBudgetId}
                clearable={false}
                size="md"
              />
            </div>
            <div className="flex flex-col gap-(--field-label-gap,0.125rem)">
              <label className="text-sm font-bold text-gray-900">Periods</label>
              <SegmentedToggle options={PERIOD_OPTIONS} value={periods} onChange={setPeriods} />
            </div>
          </>
        }
        summary={
          applied && (
            <>
              <SummaryChip label="Budget" value={applied.budgetName} />
              <SummaryChip label="Periods" value={`Last ${applied.periods}`} />
            </>
          )
        }
        collapsed={collapsed}
        hasReport={applied !== null}
        onToggle={() => setFiltersOpen((open) => !open)}
        onGenerate={generate}
        generateDisabled={!budgetId}
        generating={report.isFetching}
        onDownloadPdf={downloadPdf}
        onDownloadCsv={downloadCsv}
        downloadDisabled={!reportReady}
        pdfBusy={pdfBusy}
      />

      {applied === null ? (
        <p className="py-16 text-center text-sm text-gray-400">
          Choose a budget and how many periods to compare, then generate the report.
        </p>
      ) : report.isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Unable to load the budget report: {extractError(report.error)}
        </div>
      ) : report.isLoading || !data ? (
        <p className="py-16 text-center text-sm text-gray-400">Generating report…</p>
      ) : (
        <div className={cardClass('overflow-hidden')}>
          <header className="px-6 py-6 text-center border-b border-gray-200">
            <h2 className="text-lg font-semibold text-gray-900">Budget Report</h2>
            <p className="mt-1 text-sm text-gray-600">{applied.budgetName}</p>
            <p className="mt-1 text-xs text-gray-400">
              {rangeText} · Amounts in {data.currency}
            </p>
          </header>

          {rows.length === 0 ? (
            <p className="py-16 text-center text-sm text-gray-400">
              This budget has no lines to compare.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50 text-gray-500">
                    <th
                      rowSpan={2}
                      className="sticky left-0 z-10 min-w-64 bg-gray-50 px-4 py-2 text-left font-semibold"
                    >
                      Account
                    </th>
                    {labels.map((label, index) => (
                      <th
                        key={data.periods[index].id}
                        colSpan={3}
                        className="border-l border-gray-200 px-3 py-2 text-center font-semibold"
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                  <tr className="bg-gray-50 text-gray-500">
                    {data.periods.flatMap((period) =>
                      ['Budget', 'Actual', 'Variance'].map((head, i) => (
                        <th
                          key={`${period.id}:${head}`}
                          className={cn(
                            'min-w-28 px-3 py-1.5 text-right font-medium',
                            i === 0 && 'border-l border-gray-200',
                          )}
                        >
                          {head}
                        </th>
                      )),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    if (row.kind === 'section') {
                      return (
                        <tr key={`section:${row.label}`} className="bg-gray-100">
                          <td
                            colSpan={1 + labels.length * 3}
                            className="sticky left-0 px-4 py-1.5 font-semibold text-gray-700"
                          >
                            {row.label}
                          </td>
                        </tr>
                      );
                    }
                    const strong = row.kind !== 'line';
                    return (
                      <tr
                        key={`${row.kind}:${row.label}`}
                        className={cn(
                          'border-b border-gray-100',
                          strong && 'bg-gray-50 font-semibold',
                        )}
                      >
                        <td
                          className={cn(
                            'sticky left-0 z-10 px-4 py-1.5 text-gray-700',
                            strong ? 'bg-gray-50' : 'bg-white',
                          )}
                        >
                          {row.label}
                        </td>
                        {row.cells.flatMap((cell, index) => [
                          <td
                            key={`${index}:b`}
                            className="border-l border-gray-100 px-3 py-1.5 text-right text-gray-700"
                          >
                            <Amount value={cell.budgeted} />
                          </td>,
                          <td key={`${index}:a`} className="px-3 py-1.5 text-right text-gray-700">
                            <Amount value={cell.actual} />
                          </td>,
                          <td key={`${index}:v`} className="px-3 py-1.5 text-right">
                            <Variance cell={cell} />
                          </td>,
                        ])}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
