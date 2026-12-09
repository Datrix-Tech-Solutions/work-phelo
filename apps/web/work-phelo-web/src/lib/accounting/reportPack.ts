import type { DocumentTemplate } from '@/components/molecules/settings/document-template/templateConfig';
import { buildAgingBlocks } from '@/lib/accounting/aging';
import { agingSheet, drawAging } from '@/lib/accounting/agingExport';
import { fiscalYearStart } from '@/lib/accounting/balanceSheet';
import { cashFlowSheet, drawCashFlow } from '@/lib/accounting/cashFlowExport';
import {
  agingExport,
  balanceSheetExport,
  balanceSheetFigures,
  cashFlowExport,
  profitAndLossExport,
  profitAndLossFigures,
  trialBalanceExport,
  trialBalanceFigures,
  type AgingSide,
} from '@/lib/accounting/reportPayloads';
import { drawStatement, statementSheet } from '@/lib/accounting/statementExport';
import { drawTrialBalance, trialBalanceSheet } from '@/lib/accounting/trialBalanceExport';
import { api } from '@/lib/api';
import { createReportPdf } from '@/lib/documents/reportPdf';
import { extractError } from '@/lib/extractError';
import type {
  AccountingAgingPartyReport,
  BalanceSheetReport,
  CashFlowStatementReport,
  IncomeStatementReport,
  TrialBalanceReport,
} from '@/types/accounting';

type PackInput = {
  fromDate: string;
  toDate: string;
  periodLabel: string | null;
  years: Array<{ startDate: string; endDate: string }>;
  companyName: string;
  currency: string;
};

async function load<T>(report: string, url: string, params: Record<string, string | boolean>) {
  try {
    return (await api.get<T>(url, { params })).data;
  } catch (error) {
    throw new Error(`Could not load ${report}: ${extractError(error)}`);
  }
}

/**
 * Loads the six financial reports for one period, fresh from the server. All or nothing:
 * if any report fails this throws, so a file with a report missing is never produced.
 * They carry no comparison, cost centre filter or zero balances.
 */
export async function buildReportPack({
  fromDate,
  toDate,
  periodLabel,
  years,
  companyName,
  currency,
}: PackInput) {
  const company = { companyName, currency };
  const asOfDate = toDate;
  const aging = (side: AgingSide, name: string) =>
    load<AccountingAgingPartyReport>(name, `/accounting/${side}/aging`, { asOfDate });
  const incomeStatement = (name: string, from: string) =>
    load<IncomeStatementReport>(name, '/accounting/reports/income-statement', {
      fromDate: from,
      toDate,
    });

  const [income, balance, yearProfit, cashFlow, trial, receivables, payables] = await Promise.all([
    incomeStatement('Profit & Loss', fromDate),
    load<BalanceSheetReport>('the Balance Sheet', '/accounting/reports/balance-sheet', {
      asOfDate,
    }),
    // The balance sheet adds the fiscal year's profit to equity.
    incomeStatement('the Balance Sheet', fiscalYearStart(asOfDate, years)),
    load<CashFlowStatementReport>('Cash Flow', '/accounting/reports/cash-flow-statement', {
      fromDate,
      toDate,
    }),
    load<TrialBalanceReport>('the Trial Balance', '/accounting/reports/trial-balance', {
      asOfDate,
      includeZeroBalances: false,
    }),
    aging('receivables', 'Aged Receivables'),
    aging('payables', 'Aged Payables'),
  ]);

  const agingFor = (side: AgingSide, data: AccountingAgingPartyReport) => {
    const input = agingExport({
      side,
      blocks: buildAgingBlocks(data, ''),
      companyName,
      asOfDate,
      periodLabel,
    });
    // A page with only column headings could read as a failed download.
    if (input.blocks.length === 0) input.metaLines.push('Nothing outstanding at this date');
    return input;
  };

  const profitAndLoss = profitAndLossExport({
    ...company,
    figures: profitAndLossFigures(income, undefined, false),
    fromDate,
    toDate,
    periodLabel,
    costCentreLabel: 'All cost centres',
    comparative: null,
  });
  const balanceSheet = balanceSheetExport({
    ...company,
    figures: balanceSheetFigures({
      data: balance,
      comparativeData: undefined,
      profit: yearProfit,
      comparativeProfit: undefined,
      compare: false,
    }),
    asOfDate,
    periodLabel,
    comparative: null,
  });
  const cash = cashFlowExport({ ...company, report: cashFlow, fromDate, toDate, periodLabel });
  const trialBalance = trialBalanceExport({
    ...company,
    figures: trialBalanceFigures(trial),
    asOfDate,
    periodLabel,
    includeZero: false,
  });
  const agedReceivables = agingFor('receivables', receivables);
  const agedPayables = agingFor('payables', payables);

  return {
    filename: `financial-reports_${fromDate}_to_${toDate}`,
    profitAndLoss,
    balanceSheet,
    cash,
    trialBalance,
    agedReceivables,
    agedPayables,
    sheets: [
      statementSheet(profitAndLoss, 'Profit & Loss'),
      statementSheet(balanceSheet, 'Balance Sheet'),
      cashFlowSheet(cash),
      trialBalanceSheet(trialBalance),
      agingSheet(agedReceivables),
      agingSheet(agedPayables),
    ],
  };
}

/** One PDF with each report starting on its own page; the ageing reports are landscape. */
export async function exportReportPackPdf(
  pack: Awaited<ReturnType<typeof buildReportPack>>,
  template: DocumentTemplate | null,
) {
  let pdf = await createReportPdf({ orientation: 'portrait', template });
  drawStatement(pdf, pack.profitAndLoss);
  pdf = await pdf.addSection('portrait');
  drawStatement(pdf, pack.balanceSheet);
  pdf = await pdf.addSection('portrait');
  drawCashFlow(pdf, pack.cash);
  pdf = await pdf.addSection('portrait');
  drawTrialBalance(pdf, pack.trialBalance);
  pdf = await pdf.addSection('landscape');
  drawAging(pdf, pack.agedReceivables);
  pdf = await pdf.addSection('landscape');
  drawAging(pdf, pack.agedPayables);
  pdf.save(pack.filename);
}
