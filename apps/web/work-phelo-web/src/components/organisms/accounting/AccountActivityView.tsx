'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Icons } from '@/components/atoms/icons';
import { MultiSelect, type MultiSelectOption } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  BaseCurrencyField,
  useBaseCurrency,
} from '@/components/molecules/accounting/BaseCurrencyField';
import { ReportToolbar } from '@/components/molecules/accounting/ReportToolbar';
import {
  ReportPeriodFields,
  useReportPeriod,
} from '@/components/molecules/accounting/ReportPeriodFields';
import { SummaryChip } from '@/components/molecules/accounting/StatementBlocks';
import {
  AccountActivityLines,
  activityAmount,
} from '@/components/organisms/accounting/AccountActivityLines';
import { JournalDetailPanel } from '@/components/organisms/accounting/panels/JournalDetailPanel';
import { useAccountingAccess } from '@/hooks/accounting/useAccountingAccess';
import { useAccountActivityReport } from '@/hooks/accounting/useFinancialReports';
import { useGLAccounts } from '@/hooks/accounting/useGLAccounts';
import { useJournal } from '@/hooks/accounting/useJournals';
import { formatDate } from '@/lib/accounting/profitAndLoss';
import { extractError } from '@/lib/extractError';
import { cardClass, cn } from '@/lib/utils';
import type { AccountActivitySummary, GLAccount, GLAccountCategory } from '@/types/accounting';

const PAGE_SIZE = 25;
/** Up to this many accounts, the grouped view opens them all. */
const OPEN_ALL_LIMIT = 5;

const TYPE_OPTIONS: Array<{ value: GLAccountCategory; label: string }> = [
  { value: 'ASSET', label: 'Asset' },
  { value: 'LIABILITY', label: 'Liability' },
  { value: 'EQUITY', label: 'Equity' },
  { value: 'REVENUE', label: 'Revenue' },
  { value: 'EXPENSE', label: 'Expense' },
];

type View = 'grouped' | 'combined';

type Selection = {
  accountIds: string[];
  accountGroupIds: string[];
  classificationIds: string[];
  categories: string[];
};

type Applied = Selection & { fromDate: string; toDate: string };

const EMPTY: Selection = {
  accountIds: [],
  accountGroupIds: [],
  classificationIds: [],
  categories: [],
};

/** Lists travel as comma-separated text; an empty one is left out. */
const reportParams = (applied: Applied, page: number) => ({
  accountIds: applied.accountIds.join(',') || undefined,
  accountGroupIds: applied.accountGroupIds.join(',') || undefined,
  classificationIds: applied.classificationIds.join(',') || undefined,
  categories: applied.categories.join(',') || undefined,
  fromDate: applied.fromDate,
  toDate: applied.toDate,
  page: String(page),
  pageSize: String(PAGE_SIZE),
});

const under = (accounts: GLAccount[], categories: string[]) =>
  categories.length
    ? accounts.filter((account) => categories.includes(account.category))
    : accounts;

function chartOptions(accounts: GLAccount[], categories: string[]) {
  const list = under(accounts, categories);
  return {
    accounts: list.map((account) => ({
      value: account.id,
      label: `${account.code} — ${account.name}`,
    })),
    groups: distinctOptions(list.map((account) => account.accountGroup)),
    classifications: distinctOptions(list.map((account) => account.classification)),
  };
}

/**
 * A type on its own means all of its accounts. Once something under it is picked, the type has
 * only narrowed the lists, so it is not sent and the report keeps to what was picked.
 */
function toReport(selection: Selection, accounts: GLAccount[]): Selection {
  return {
    ...selection,
    categories: selection.categories.filter(
      (category) =>
        !accounts.some(
          (account) =>
            account.category === category &&
            (selection.accountIds.includes(account.id) ||
              selection.accountGroupIds.includes(account.accountGroup?.id ?? '') ||
              selection.classificationIds.includes(account.classification?.id ?? '')),
        ),
    ),
  };
}

/** The distinct groups or classifications the chart's accounts sit under. */
function distinctOptions(
  items: Array<{ id: string | null; code: string; name: string } | null>,
): MultiSelectOption[] {
  const byId = new Map<string, MultiSelectOption & { code: string }>();
  for (const item of items) {
    if (item?.id) {
      byId.set(item.id, { value: item.id, label: `${item.code} — ${item.name}`, code: item.code });
    }
  }
  return [...byId.values()].sort((a, b) => a.code.localeCompare(b.code));
}

function Totals({ row }: { row: AccountActivitySummary }) {
  const figures = [
    ['Opening', row.openingBalance],
    ['Debit', row.totalDebit],
    ['Credit', row.totalCredit],
    ['Closing', row.closingBalance],
  ];
  return (
    <dl className="grid grid-cols-4 gap-4 text-right">
      {figures.map(([label, value]) => (
        <div key={label} className="min-w-24">
          <dt className="text-xs text-gray-400">{label}</dt>
          <dd className="text-sm font-medium text-gray-900">{activityAmount(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One account of the grouped view; its lines are only fetched while it is open. */
function AccountSection({
  row,
  applied,
  initiallyOpen,
  onViewJournal,
}: {
  row: AccountActivitySummary;
  applied: Applied;
  initiallyOpen: boolean;
  onViewJournal?: (journalId: string) => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [page, setPage] = useState(1);
  const report = useAccountActivityReport(
    reportParams({ ...applied, ...EMPTY, accountIds: [row.account.id] }, page),
    open,
  );

  return (
    <div className={cardClass('flex flex-col')}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex flex-wrap items-center justify-between gap-4 p-4 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Icons.ChevronDown
            className={cn('w-4 h-4 transition-transform', !open && '-rotate-90')}
          />
          {row.account.code} — {row.account.name}
        </span>
        <Totals row={row} />
      </button>
      {open && (
        <div className="px-4 pb-4">
          {report.isError ? (
            <p className="text-sm text-red-700">{extractError(report.error)}</p>
          ) : (
            <AccountActivityLines
              report={report.data}
              isLoading={report.isLoading}
              showAccount={false}
              onPageChange={setPage}
              onViewJournal={onViewJournal}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function AccountActivityView() {
  const period = useReportPeriod();
  const currency = useBaseCurrency();
  const { can } = useAccountingAccess();
  const queryClient = useQueryClient();
  const { data: accounts = [] } = useGLAccounts();
  const [selection, setSelection] = useState<Selection>(EMPTY);
  const [view, setView] = useState<View>('grouped');
  const [hideEmpty, setHideEmpty] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [journalId, setJournalId] = useState<string>();
  // Filters are only applied on Generate, so editing a field never refetches on its own.
  const [applied, setApplied] = useState<Applied | null>(null);

  const report = useAccountActivityReport(
    applied ? reportParams(applied, page) : {},
    applied !== null,
  );
  const journal = useJournal(journalId);
  const onViewJournal = can('accounting.journals:VIEW') ? setJournalId : undefined;

  // Choosing account types narrows the other lists to what sits under them.
  const options = useMemo(
    () => chartOptions(accounts, selection.categories),
    [accounts, selection.categories],
  );

  const picked = Object.values(selection).reduce((total, list) => total + list.length, 0);
  const data = report.data;
  const rows = (data?.accounts ?? []).filter(
    (row) => !hideEmpty || row.lineCount > 0 || Number(row.openingBalance) !== 0,
  );

  const generate = () => {
    if (!period.range || !picked) return;
    setFiltersOpen(false);
    setPage(1);
    setApplied({ ...toReport(selection, accounts), ...period.range });
  };

  const select = (key: keyof Selection) => (values: string[]) =>
    setSelection((current) => {
      const next = { ...current, [key]: values };
      if (key !== 'categories') return next;
      // Picks the narrowed lists no longer offer would stay in the report unseen, so drop them.
      const offered = chartOptions(accounts, values);
      const keep = (ids: string[], choices: MultiSelectOption[]) =>
        ids.filter((id) => choices.some((choice) => choice.value === id));
      return {
        ...next,
        accountIds: keep(next.accountIds, offered.accounts),
        accountGroupIds: keep(next.accountGroupIds, offered.groups),
        classificationIds: keep(next.classificationIds, offered.classifications),
      };
    });

  const closeJournal = () => {
    setJournalId(undefined);
    // The panel can reverse or void the journal, which changes these figures.
    queryClient.invalidateQueries({ queryKey: ['accounting', 'reports', 'account-activity'] });
  };

  const fields: Array<[keyof Selection, string, MultiSelectOption[]]> = [
    ['categories', 'Account types', TYPE_OPTIONS],
    ['classificationIds', 'Classifications', options.classifications],
    ['accountGroupIds', 'Parent accounts', options.groups],
    ['accountIds', 'Accounts', options.accounts],
  ];

  return (
    <section className="flex flex-col gap-6">
      <ReportToolbar
        fields={
          <>
            {fields.map(([key, label, choices]) => (
              <div key={key} className="w-56">
                <MultiSelect
                  label={label}
                  placeholder="None"
                  options={choices}
                  value={selection[key]}
                  onChange={select(key)}
                  hideChips
                />
              </div>
            ))}
            <ReportPeriodFields period={period} />
            <BaseCurrencyField currency={currency} />
          </>
        }
        summary={
          applied && (
            <>
              <SummaryChip
                label="Period"
                value={`${formatDate(applied.fromDate)} – ${formatDate(applied.toDate)}`}
              />
              <SummaryChip label="Accounts" value={String(data?.accounts.length ?? '…')} />
              {currency && <SummaryChip label="Currency" value={currency} />}
            </>
          )
        }
        collapsed={applied !== null && !filtersOpen}
        hasReport={applied !== null}
        onToggle={() => setFiltersOpen((open) => !open)}
        onGenerate={generate}
        generateDisabled={!period.range || !picked}
        generating={report.isFetching}
      />

      {applied === null ? (
        <p className="py-16 text-center text-sm text-gray-400">
          Choose accounts and a period, then generate the report.
        </p>
      ) : report.isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Unable to load account activity: {extractError(report.error)}
        </div>
      ) : !data ? (
        <p className="py-16 text-center text-sm text-gray-400">Generating report…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-56">
              <SearchSelect
                label="View"
                placeholder="View"
                options={[
                  { value: 'grouped', label: 'Grouped by account' },
                  { value: 'combined', label: 'Combined list' },
                ]}
                value={view}
                onChange={(value) => setView(value as View)}
                clearable={false}
              />
            </div>
            <label className="flex items-center gap-2 pb-2.5 text-sm text-gray-700 select-none">
              <input
                type="checkbox"
                checked={hideEmpty}
                onChange={(event) => setHideEmpty(event.target.checked)}
              />
              Hide accounts with no balance or activity
            </label>
            <p className="ml-auto pb-2.5 text-sm text-gray-600">
              Total debits{' '}
              <span className="font-semibold text-gray-900">{activityAmount(data.totalDebit)}</span>
              {' · '}Total credits{' '}
              <span className="font-semibold text-gray-900">
                {activityAmount(data.totalCredit)}
              </span>
            </p>
          </div>
          <p className="text-xs text-gray-400">
            Only the selected accounts are shown, so debits and credits need not match. Revenue and
            expense opening balances start from the beginning of the fiscal year.
          </p>

          {rows.length === 0 ? (
            <p className="py-16 text-center text-sm text-gray-400">
              No balance or activity for this selection.
            </p>
          ) : view === 'grouped' ? (
            rows.map((row) => (
              <AccountSection
                key={`${row.account.id}-${applied.fromDate}-${applied.toDate}`}
                row={row}
                applied={applied}
                initiallyOpen={rows.length <= OPEN_ALL_LIMIT}
                onViewJournal={onViewJournal}
              />
            ))
          ) : (
            <>
              <div className={cardClass('flex flex-col divide-y divide-gray-100')}>
                {rows.map((row) => (
                  <div
                    key={row.account.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                  >
                    <span className="text-sm text-gray-900">
                      {row.account.code} — {row.account.name}
                    </span>
                    <Totals row={row} />
                  </div>
                ))}
              </div>
              <AccountActivityLines
                report={data}
                isLoading={report.isFetching}
                showAccount
                onPageChange={setPage}
                onViewJournal={onViewJournal}
              />
            </>
          )}
        </>
      )}

      <JournalDetailPanel
        journal={journalId ? (journal.data ?? null) : null}
        onClose={closeJournal}
      />
    </section>
  );
}
