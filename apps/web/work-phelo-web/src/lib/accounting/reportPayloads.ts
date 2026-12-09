/**
 * Turns loaded report data into what the downloads print. Each report screen and the
 * combined download both build from here, so their figures and wording match.
 */
import type { AgingCurrencyBlock } from '@/lib/accounting/aging';
import type { AgingExport } from '@/lib/accounting/agingExport';
import type { CashFlowExport } from '@/lib/accounting/cashFlowExport';
import { formatDate, mergeSection, toCents } from '@/lib/accounting/profitAndLoss';
import type { ExtraRow, StatementExport } from '@/lib/accounting/statementExport';
import { buildTrialCategories } from '@/lib/accounting/trialBalance';
import type { TrialBalanceExport } from '@/lib/accounting/trialBalanceExport';
import type {
  BalanceSheetReport,
  CashFlowStatementReport,
  IncomeStatementReport,
  TrialBalanceReport,
} from '@/types/accounting';

type Company = { companyName: string; currency: string };

const asAtLine = (asOfDate: string, periodLabel: string | null) =>
  `${periodLabel ? `${periodLabel} · ` : ''}As at ${formatDate(asOfDate)}`;

// ---------------------------------------------------------------- Profit & Loss

export function profitAndLossFigures(
  data: IncomeStatementReport | undefined,
  comparativeData: IncomeStatementReport | undefined,
  showZero: boolean,
) {
  const figures = (key: 'totalRevenue' | 'totalExpenses' | 'netProfitOrLoss') => ({
    current: toCents(data?.[key] ?? '0'),
    previous: toCents(comparativeData?.[key] ?? '0'),
  });
  return {
    revenue: data ? mergeSection(data, comparativeData, 'REVENUE', showZero) : [],
    expenses: data ? mergeSection(data, comparativeData, 'EXPENSE', showZero) : [],
    totals: {
      revenue: figures('totalRevenue'),
      expenses: figures('totalExpenses'),
      net: figures('netProfitOrLoss'),
    },
  };
}

export function profitAndLossExport({
  figures: { revenue, expenses, totals },
  companyName,
  currency,
  fromDate,
  toDate,
  periodLabel,
  costCentreLabel,
  comparative,
}: Company & {
  figures: ReturnType<typeof profitAndLossFigures>;
  fromDate: string;
  toDate: string;
  periodLabel: string | null;
  costCentreLabel: string;
  comparative: { fromDate: string; toDate: string; label: string } | null;
}): StatementExport {
  const dates = `${formatDate(fromDate)} to ${formatDate(toDate)}`;
  return {
    title: 'Profit & Loss Statement',
    companyName,
    currency,
    metaLines: [
      `For the period ${periodLabel ? `${periodLabel} (${dates})` : dates}`,
      ...(comparative
        ? [
            `Compared with ${formatDate(comparative.fromDate)} to ${formatDate(comparative.toDate)} (${comparative.label})`,
          ]
        : []),
      `${costCentreLabel} · ${currency ? `Amounts in ${currency} · ` : ''}Posted entries only`,
    ],
    columnLabels: { current: 'Current', previous: 'Comparative' },
    sections: [
      {
        title: 'Revenue',
        classifications: revenue,
        totalLabel: 'Total Revenue',
        totals: totals.revenue,
      },
      {
        title: 'Expenses',
        classifications: expenses,
        totalLabel: 'Total Expenses',
        totals: totals.expenses,
      },
    ],
    closing: [
      {
        label: totals.net.current < 0 ? 'Net Loss' : 'Net Profit',
        figures: totals.net,
        tone: totals.net.current < 0 ? 'negative' : 'positive',
      },
    ],
    compare: comparative !== null,
    filename: `profit-and-loss_${fromDate}_to_${toDate}`,
  };
}

// ---------------------------------------------------------------- Balance Sheet

export const PROFIT_LABEL = 'Current period profit / (loss)';

export function balanceSheetFigures({
  data,
  comparativeData,
  profit,
  comparativeProfit,
  compare,
}: {
  data: BalanceSheetReport | undefined;
  comparativeData: BalanceSheetReport | undefined;
  profit: IncomeStatementReport | undefined;
  comparativeProfit: IncomeStatementReport | undefined;
  compare: boolean;
}) {
  const profitFigures = {
    current: toCents(profit?.netProfitOrLoss ?? '0'),
    previous: toCents(comparativeProfit?.netProfitOrLoss ?? '0'),
  };
  const equityExtraRows: ExtraRow[] =
    profitFigures.current !== 0 || profitFigures.previous !== 0
      ? [{ label: PROFIT_LABEL, ...profitFigures }]
      : [];

  const totals = {
    assets: {
      current: toCents(data?.totalAssets ?? '0'),
      previous: toCents(comparativeData?.totalAssets ?? '0'),
    },
    liabilities: {
      current: toCents(data?.totalLiabilities ?? '0'),
      previous: toCents(comparativeData?.totalLiabilities ?? '0'),
    },
    equity: {
      current: toCents(data?.totalEquity ?? '0') + profitFigures.current,
      previous: toCents(comparativeData?.totalEquity ?? '0') + profitFigures.previous,
    },
  };
  const liabilitiesAndEquity = {
    current: totals.liabilities.current + totals.equity.current,
    previous: totals.liabilities.previous + totals.equity.previous,
  };
  // Assets less liabilities and equity: zero when the books balance.
  const imbalance = {
    current: totals.assets.current - liabilitiesAndEquity.current,
    previous: totals.assets.previous - liabilitiesAndEquity.previous,
  };

  return {
    assets: data ? mergeSection(data, comparativeData, 'ASSET', false) : [],
    liabilities: data ? mergeSection(data, comparativeData, 'LIABILITY', false) : [],
    equity: data ? mergeSection(data, comparativeData, 'EQUITY', false) : [],
    equityExtraRows,
    totals,
    liabilitiesAndEquity,
    imbalance,
    balanced: imbalance.current === 0 && (!compare || imbalance.previous === 0),
  };
}

export function balanceSheetExport({
  figures,
  companyName,
  currency,
  asOfDate,
  periodLabel,
  comparative,
}: Company & {
  figures: ReturnType<typeof balanceSheetFigures>;
  asOfDate: string;
  periodLabel: string | null;
  comparative: { asOfDate: string; label: string } | null;
}): StatementExport {
  return {
    title: 'Balance Sheet',
    companyName,
    currency,
    metaLines: [
      asAtLine(asOfDate, periodLabel),
      ...(comparative
        ? [`Compared with ${formatDate(comparative.asOfDate)} (${comparative.label})`]
        : []),
      `${currency ? `Amounts in ${currency} · ` : ''}Posted entries only`,
    ],
    columnLabels: {
      current: formatDate(asOfDate),
      previous: comparative ? formatDate(comparative.asOfDate) : 'Comparative',
    },
    sections: [
      {
        title: 'Assets',
        classifications: figures.assets,
        totalLabel: 'Total Assets',
        emphasizeTotal: true,
        totals: figures.totals.assets,
      },
      {
        title: 'Liabilities',
        classifications: figures.liabilities,
        totalLabel: 'Total Liabilities',
        totals: figures.totals.liabilities,
      },
      {
        title: 'Equity',
        classifications: figures.equity,
        totalLabel: 'Total Equity',
        totals: figures.totals.equity,
        extraRows: figures.equityExtraRows,
      },
    ],
    closing: [
      {
        label: 'Total Liabilities and Equity',
        figures: figures.liabilitiesAndEquity,
        tone: 'neutral',
      },
      {
        label: 'Balance check (assets – liabilities – equity)',
        figures: figures.imbalance,
        tone: figures.balanced ? 'positive' : 'negative',
      },
    ],
    compare: comparative !== null,
    filename: `balance-sheet_${asOfDate}`,
  };
}

// ---------------------------------------------------------------- Cash flow

export function cashFlowExport({
  report,
  companyName,
  currency,
  fromDate,
  toDate,
  periodLabel,
}: Company & {
  report: CashFlowStatementReport;
  fromDate: string;
  toDate: string;
  periodLabel: string | null;
}): CashFlowExport {
  return {
    companyName,
    currency,
    metaLines: [
      `${periodLabel ? `${periodLabel} · ` : ''}For the period ${formatDate(fromDate)} to ${formatDate(toDate)}`,
      `${currency ? `Amounts in ${currency} · ` : ''}Posted entries only · Indirect method`,
    ],
    report,
    filename: `cash-flow-statement_${fromDate}_${toDate}`,
  };
}

// ---------------------------------------------------------------- Trial balance

export function trialBalanceFigures(data: TrialBalanceReport | undefined) {
  const totals = {
    debit: toCents(data?.totalDebit ?? '0'),
    credit: toCents(data?.totalCredit ?? '0'),
  };
  return {
    categories: data ? buildTrialCategories(data) : [],
    totals,
    // Zero when the ledger balances.
    imbalance: totals.debit - totals.credit,
  };
}

export const trialBalanceScope = (currency: string, includeZero: boolean) =>
  `${currency ? `Amounts in ${currency} · ` : ''}Posted entries only${
    includeZero ? ' · Zero balances included' : ''
  }`;

export function trialBalanceExport({
  figures,
  companyName,
  currency,
  asOfDate,
  periodLabel,
  includeZero,
}: Company & {
  figures: ReturnType<typeof trialBalanceFigures>;
  asOfDate: string;
  periodLabel: string | null;
  includeZero: boolean;
}): TrialBalanceExport {
  return {
    companyName,
    currency,
    metaLines: [asAtLine(asOfDate, periodLabel), trialBalanceScope(currency, includeZero)],
    ...figures,
    filename: `trial-balance_${asOfDate}`,
  };
}

// ---------------------------------------------------------------- Aged receivables / payables

export type AgingSide = 'receivables' | 'payables';

export const AGING_COPY: Record<
  AgingSide,
  { title: string; partyLabel: string; documents: string; filePrefix: string }
> = {
  receivables: {
    title: 'Aged Receivables',
    partyLabel: 'Customer',
    documents: 'invoices',
    filePrefix: 'aged-receivables',
  },
  payables: {
    title: 'Aged Payables',
    partyLabel: 'Vendor',
    documents: 'bills',
    filePrefix: 'aged-payables',
  },
};

export const agingScope = (side: AgingSide) =>
  `Aged by due date · Amounts in each document's own currency · Posted ${AGING_COPY[side].documents} only`;

export function agingExport({
  side,
  blocks,
  companyName,
  asOfDate,
  periodLabel,
  search = '',
}: {
  side: AgingSide;
  blocks: AgingCurrencyBlock[];
  companyName: string;
  asOfDate: string;
  periodLabel: string | null;
  search?: string;
}): AgingExport {
  const copy = AGING_COPY[side];
  const term = search.trim();
  return {
    title: copy.title,
    companyName,
    metaLines: [
      asAtLine(asOfDate, periodLabel),
      agingScope(side),
      ...(term ? [`${copy.partyLabel} matching "${term}"`] : []),
    ],
    partyLabel: copy.partyLabel,
    blocks,
    filename: `${copy.filePrefix}_${asOfDate}`,
  };
}
