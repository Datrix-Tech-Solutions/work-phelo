import { createReportPdf, type ReportPdf } from '@/lib/documents/reportPdf';
import { exportToCsv } from '@/lib/exportCsv';
import { formatCents, toCents } from '@/lib/accounting/profitAndLoss';
import type { ReportSheet } from '@/lib/accounting/reportSheet';
import type { CashFlowStatementReport } from '@/types/accounting';

export type CashFlowExport = {
  companyName: string;
  /** Base currency code; empty when accounting has no base currency configured yet. */
  currency: string;
  /** Lines under the title: the period and what the figures cover. */
  metaLines: string[];
  report: CashFlowStatementReport;
  /** File name without extension. */
  filename: string;
};

type RowKind = 'section' | 'line' | 'section-total' | 'closing' | 'balance';
type Row = { kind: RowKind; code?: string; label: string; cents?: number };

const TITLE = 'Cash Flow Statement';
const INDENT: Record<RowKind, number> = {
  section: 0,
  line: 1,
  'section-total': 0,
  closing: 0,
  balance: 0,
};

/** Flattens the statement into the same top-to-bottom rows the screen shows. */
function buildRows({ report }: CashFlowExport): Row[] {
  const { operatingActivities, investingActivities, financingActivities } = report;
  const rows: Row[] = [];
  const section = (
    title: string,
    lines: CashFlowStatementReport['investingActivities']['lines'],
    total: string,
    netIncome?: string,
  ) => {
    rows.push({ kind: 'section', label: title });
    if (netIncome !== undefined) {
      rows.push({ kind: 'line', label: 'Net Income', cents: toCents(netIncome) });
    }
    for (const line of lines) {
      rows.push({
        kind: 'line',
        code: line.account.code,
        label: line.account.name,
        cents: toCents(line.amount),
      });
    }
    rows.push({
      kind: 'section-total',
      label: `Net Cash from ${title}`,
      cents: toCents(total),
    });
  };

  section(
    'Operating Activities',
    operatingActivities.adjustments,
    operatingActivities.total,
    operatingActivities.netIncome,
  );
  section('Investing Activities', investingActivities.lines, investingActivities.total);
  section('Financing Activities', financingActivities.lines, financingActivities.total);
  rows.push(
    { kind: 'closing', label: 'Net Change in Cash', cents: toCents(report.netChangeInCash) },
    { kind: 'balance', label: 'Opening Cash Balance', cents: toCents(report.openingCash) },
    { kind: 'closing', label: 'Closing Cash Balance', cents: toCents(report.closingCash) },
  );
  return rows;
}

/** The on-screen reconciliation warning, so a downloaded copy cannot pass as reconciled. */
function reconciliationWarning({ report }: CashFlowExport): string | null {
  const { reconciliation } = report;
  if (reconciliation.isReconciled) return null;
  return `This statement does not reconcile to cash: the three sections come to ${reconciliation.netChangeInCash}, but the cash accounts moved by ${reconciliation.cashMovement} (difference ${reconciliation.difference}).`;
}

const decimal = (cents: number) => (cents / 100).toFixed(2);

/** Numbers are written as plain decimals so Excel reads them as numbers, not text. */
export function exportCashFlowCsv(input: CashFlowExport) {
  const warning = reconciliationWarning(input);
  const body = buildRows(input).map((row) => {
    const label = `${'  '.repeat(INDENT[row.kind])}${row.label}`;
    if (row.cents === undefined) return [row.code ?? '', label];
    return [row.code ?? '', label, decimal(row.cents)];
  });

  exportToCsv(
    input.filename,
    [input.companyName || TITLE],
    [
      ...(input.companyName ? [[TITLE]] : []),
      ...input.metaLines.map((line) => [line]),
      ...(warning ? [[warning]] : []),
      [],
      ['Code', 'Account', input.currency ? `Amount (${input.currency})` : 'Amount'],
      ...body,
    ],
  );
}

export async function exportCashFlowPdf(input: CashFlowExport) {
  const pdf = await createReportPdf({ orientation: 'portrait', template: null });
  drawCashFlow(pdf, input);
  pdf.save(input.filename);
}

export function drawCashFlow(
  { doc, autoTable, font, margin, heading }: ReportPdf,
  input: CashFlowExport,
) {
  let startY = heading(TITLE, input.metaLines, input.companyName);
  const warning = reconciliationWarning(input);
  if (warning) {
    const width = doc.internal.pageSize.getWidth() - margin.left - margin.right;
    doc.setFontSize(10);
    const wrapped: string[] = doc.splitTextToSize(warning, width);
    doc.setTextColor(185, 28, 28);
    doc.text(wrapped, margin.left, startY - 1);
    startY += wrapped.length * 5 + 2;
    doc.setTextColor(0, 0, 0);
  }

  const rows = buildRows(input);
  const body = rows.map((row) => [
    row.code ? `${row.code}   ${row.label}` : row.label,
    row.cents === undefined ? '' : formatCents(row.cents),
  ]);

  autoTable(doc, {
    startY,
    head: [['', input.currency || 'Amount']],
    body,
    theme: 'plain',
    margin,
    styles: { font, fontSize: 9, cellPadding: { top: 1.3, bottom: 1.3, left: 2, right: 2 } },
    headStyles: {
      fontStyle: 'bold',
      fillColor: [243, 244, 246],
      textColor: [90, 90, 90],
      halign: 'right',
    },
    columnStyles: { 1: { cellWidth: 40, halign: 'right' } },
    didParseCell: ({ section, row, column, cell }) => {
      if (section !== 'body') return;
      const source = rows[row.index];
      if (column.index === 0) {
        cell.styles.halign = 'left';
        cell.styles.cellPadding = {
          top: 1.3,
          bottom: 1.3,
          right: 2,
          left: 2 + INDENT[source.kind] * 4,
        };
      }
      switch (source.kind) {
        case 'section':
          cell.styles.fontStyle = 'bold';
          cell.styles.fillColor = [243, 244, 246];
          break;
        case 'section-total':
          cell.styles.fontStyle = 'bold';
          break;
        case 'closing':
          cell.styles.fontStyle = 'bold';
          cell.styles.fontSize = 10.5;
          break;
      }
    },
  });
}

export function cashFlowSheet(input: CashFlowExport): ReportSheet {
  const warning = reconciliationWarning(input);
  return {
    name: 'Cash Flow',
    title: TITLE,
    companyName: input.companyName,
    metaLines: [...input.metaLines, ...(warning ? [warning] : [])],
    columns: ['Code', 'Account', input.currency ? `Amount (${input.currency})` : 'Amount'],
    widths: [14, 52, 18],
    indentColumn: 1,
    rows: buildRows(input).map((row) => ({
      cells: [row.code ?? '', row.label, row.cents === undefined ? null : row.cents / 100],
      indent: INDENT[row.kind],
      bold: row.kind !== 'line' && row.kind !== 'balance',
    })),
  };
}
