import type { ReportSheet } from '@/lib/accounting/reportSheet';
import { downloadWorkbook } from '@/lib/projectTimesheet';

const AMOUNT_FORMAT = '#,##0.00;-#,##0.00';

/** One workbook with a tab per report. Amounts stay numbers, so they can be summed. */
export async function exportReportPackExcel(sheets: ReportSheet[], filename: string) {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();

  for (const report of sheets) {
    const sheet = workbook.addWorksheet(report.name);
    report.widths.forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });

    if (report.companyName) sheet.addRow([report.companyName]).font = { bold: true };
    sheet.addRow([report.title]).font = { bold: true, size: 14 };
    for (const line of report.metaLines) sheet.addRow([line]);
    sheet.addRow([]);
    sheet.addRow(report.columns).font = { bold: true };

    for (const { cells, bold, indent } of report.rows) {
      const row = sheet.addRow(
        cells.map((cell) =>
          cell !== null && typeof cell === 'object' ? cell.percent / 100 : cell,
        ),
      );
      if (bold) row.font = { bold: true };
      cells.forEach((cell, index) => {
        if (typeof cell === 'number') row.getCell(index + 1).numFmt = AMOUNT_FORMAT;
        else if (cell !== null && typeof cell === 'object') row.getCell(index + 1).numFmt = '0.0%';
      });
      if (indent) row.getCell(report.indentColumn + 1).alignment = { indent };
    }
  }

  await downloadWorkbook(workbook, `${filename}.xlsx`);
}
