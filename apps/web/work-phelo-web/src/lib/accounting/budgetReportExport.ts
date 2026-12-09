import type { DocumentTemplate } from '@/components/molecules/settings/document-template/templateConfig';
import { createReportPdf, type ReportPdf } from '@/lib/documents/reportPdf';
import { exportToCsv } from '@/lib/exportCsv';
import { formatDateRange } from '@/lib/formatters';
import type { BudgetComparison } from '@/types/accounting';

export type BudgetReportCell = {
  budgeted: number | null;
  actual: number | null;
  /** actual − budgeted; null when either side is missing. */
  variance: number | null;
  /** true = under budget for expenses / over for income; null when there is no variance. */
  favorable: boolean | null;
};

export type BudgetReportRow = {
  kind: 'section' | 'line' | 'total' | 'net';
  label: string;
  /** One per period; empty on section headings. */
  cells: BudgetReportCell[];
};

export type BudgetReportExport = {
  title: string;
  companyName: string;
  metaLines: string[];
  periodLabels: string[];
  rows: BudgetReportRow[];
  /** File name without extension. */
  filename: string;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

const SECTIONS = [
  { title: 'Income', totalLabel: 'Total income', category: 'REVENUE', upIsGood: true },
  { title: 'Expense', totalLabel: 'Total expense', category: 'EXPENSE', upIsGood: false },
] as const;

function toCell(
  budgeted: number | null,
  actual: number | null,
  upIsGood: boolean,
): BudgetReportCell {
  if (budgeted === null || actual === null) {
    return { budgeted, actual, variance: null, favorable: null };
  }
  const variance = round2(actual - budgeted);
  return { budgeted, actual, variance, favorable: upIsGood ? variance >= 0 : variance <= 0 };
}

/** "Dec 2026" for a whole calendar month, otherwise the full date range. */
export function periodLabel(startDate: string, endDate: string): string {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const lastOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  if (start.getUTCDate() === 1 && end.getTime() === lastOfMonth.getTime()) {
    return start.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return formatDateRange(startDate, endDate);
}

/** The report as it is laid out top to bottom: Income, Expense, then Net when both exist. */
export function buildBudgetReportRows(data: BudgetComparison): BudgetReportRow[] {
  const count = data.periods.length;
  const rows: BudgetReportRow[] = [];
  const totals: BudgetReportCell[][] = [];

  for (const section of SECTIONS) {
    const lines = data.rows.filter((row) => row.category === section.category);
    if (lines.length === 0) continue;

    rows.push({ kind: 'section', label: section.title, cells: [] });
    for (const line of lines) {
      const centre = line.costCentreCode ? ` · ${line.costCentreCode}` : '';
      rows.push({
        kind: 'line',
        label: `${line.accountCode} ${line.accountName}${centre}`,
        cells: line.cells.map((cell) =>
          cell ? toCell(cell.budgeted, cell.actual, section.upIsGood) : toCell(null, null, true),
        ),
      });
    }

    const total = Array.from({ length: count }, (_, index) => {
      const present = lines.flatMap((line) => (line.cells[index] ? [line.cells[index]] : []));
      if (present.length === 0) return toCell(null, null, section.upIsGood);
      const budgeted = round2(present.reduce((sum, cell) => sum + (cell?.budgeted ?? 0), 0));
      const actual = round2(present.reduce((sum, cell) => sum + (cell?.actual ?? 0), 0));
      return toCell(budgeted, actual, section.upIsGood);
    });
    totals.push(total);
    rows.push({ kind: 'total', label: section.totalLabel, cells: total });
  }

  if (totals.length === 2) {
    const [income, expense] = totals;
    rows.push({
      kind: 'net',
      label: 'Net',
      cells: income.map((cell, index) =>
        toCell(
          round2((cell.budgeted ?? 0) - (expense[index].budgeted ?? 0)),
          round2((cell.actual ?? 0) - (expense[index].actual ?? 0)),
          true,
        ),
      ),
    });
  }
  return rows;
}

export function formatAmount(value: number) {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatVariance(value: number) {
  return `${value >= 0 ? '+' : '−'}${formatAmount(Math.abs(value))}`;
}

const decimal = (value: number | null) => (value === null ? '' : value.toFixed(2));

const COLUMN_HEADS = ['Budget', 'Actual', 'Variance'];

export function exportBudgetReportCsv(input: BudgetReportExport) {
  const columns = [
    'Account',
    ...input.periodLabels.flatMap((label) => COLUMN_HEADS.map((head) => `${label} ${head}`)),
  ];
  const body = input.rows.map((row) => [
    row.label,
    ...row.cells.flatMap((cell) => [
      decimal(cell.budgeted),
      decimal(cell.actual),
      decimal(cell.variance),
    ]),
  ]);
  exportToCsv(
    input.filename,
    [input.companyName || input.title],
    [
      ...(input.companyName ? [[input.title]] : []),
      ...input.metaLines.map((line) => [line]),
      [],
      columns,
      ...body,
    ],
  );
}

/** Periods per table in the PDF — more than this makes the columns too narrow to read. */
const PDF_PERIODS_PER_TABLE = 4;

export async function exportBudgetReportPdf(
  input: BudgetReportExport,
  template: DocumentTemplate | null,
) {
  const pdf = await createReportPdf({ orientation: 'landscape', template });
  drawBudgetReport(pdf, input);
  pdf.save(input.filename);
}

export function drawBudgetReport(
  { doc, autoTable, font, margin, heading }: ReportPdf,
  input: BudgetReportExport,
) {
  let startY = heading(input.title, input.metaLines, input.companyName);

  for (let from = 0; from < input.periodLabels.length; from += PDF_PERIODS_PER_TABLE) {
    const to = Math.min(from + PDF_PERIODS_PER_TABLE, input.periodLabels.length);
    const labels = input.periodLabels.slice(from, to);

    autoTable(doc, {
      startY,
      head: [
        [
          { content: '', rowSpan: 2 },
          ...labels.map((label) => ({
            content: label,
            colSpan: COLUMN_HEADS.length,
            styles: { halign: 'center' as const },
          })),
        ],
        labels.flatMap(() => COLUMN_HEADS),
      ],
      body: input.rows.map((row) => [
        row.label,
        ...row.cells
          .slice(from, to)
          .flatMap((cell) => [
            cell.budgeted === null ? '—' : formatAmount(cell.budgeted),
            cell.actual === null ? '—' : formatAmount(cell.actual),
            cell.variance === null ? '—' : formatVariance(cell.variance),
          ]),
      ]),
      theme: 'plain',
      margin,
      styles: { font, fontSize: 8, cellPadding: { top: 1.2, bottom: 1.2, left: 2, right: 2 } },
      headStyles: {
        fontStyle: 'bold',
        fillColor: [243, 244, 246],
        textColor: [90, 90, 90],
        halign: 'right',
      },
      didParseCell: ({ section, row, column, cell }) => {
        if (column.index === 0) cell.styles.halign = 'left';
        if (section !== 'body') return;
        const source = input.rows[row.index];
        if (source.kind === 'section') {
          cell.styles.fontStyle = 'bold';
          cell.styles.fillColor = [243, 244, 246];
        } else if (source.kind === 'total' || source.kind === 'net') {
          cell.styles.fontStyle = 'bold';
        }
        // Every third column is a variance: green when favourable, red when not.
        if (column.index > 0 && (column.index - 1) % COLUMN_HEADS.length === 2) {
          const variance =
            source.cells[from + Math.floor((column.index - 1) / COLUMN_HEADS.length)];
          if (variance?.favorable != null) {
            cell.styles.textColor = variance.favorable ? [22, 163, 74] : [220, 38, 38];
          }
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    startY = (finalY ?? startY) + 8;
  }
}
