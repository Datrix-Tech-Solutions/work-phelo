// GENERATED from packages/payslip-pdf/src/payslip.ts by scripts/sync-payslip-pdf.mjs.
// Do not edit this copy. Change the package, then run: npm run sync:payslip-pdf

import type { jsPDF } from 'jspdf';
import type { autoTable } from 'jspdf-autotable';
import { NUMBER_LOCALE, formatMoney, getPayrollLabels, resolvePayrollCurrency } from './display';

export * from './display';

/** What the layout needs from jsPDF. The caller imports it, so this works in the browser and in Node. */
export interface PayslipPdfDeps {
  jsPDF: new (options: { orientation: 'portrait'; unit: 'mm'; format: 'a4' }) => jsPDF;
  autoTable: typeof autoTable;
}

export interface PayslipCompanyInfo {
  name: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface PayslipEmployeeInfo {
  firstName: string;
  lastName: string;
  employeeNumber?: string;
  jobTitle?: string;
  department?: string;
  tinNumber?: string;
  ssnit?: string;
  branchName?: string;
  branchAddress?: string;
  branchCity?: string;
  branchRegion?: string;
  branchCountry?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountNumber?: string;
}

export interface PayslipYTD {
  grossEarnings: number;
  ssnitContribution: number;
  payeTax: number;
  netPay: number;
}

/** The parts of a payroll item a payslip is drawn from. Amounts are decimal strings. */
export interface PayslipItem {
  id: string;
  basicSalary: string;
  commissionAmount?: string;
  transportAmount: string;
  totalAllowances: string;
  otherDeductions: string;
  overtimePay: string;
  bonus: string;
  thirteenthMonth: string;
  grossSalary: string;
  employeeSSNIT: string;
  tier3Employee: string;
  payeTax: string;
  totalDeductions: string;
  netSalary: string;
  compensationTypeSnapshot?: string;
  taxPolicySnapshot?: string;
  allowanceItems?: { name: string; amount: string }[];
  deductionItems?: { name: string; amount: string }[];
  /** Used when no full employee profile is passed. */
  employee?: {
    firstName: string;
    lastName: string;
    employeeNumber: string;
    jobTitle: string;
    department?: string | null;
    tinNumber?: string | null;
    ssnit?: string | null;
    branchName?: string | null;
    bankName?: string | null;
    bankBranch?: string | null;
    bankAccountNumber?: string | null;
  };
  payrollRun?: {
    month: number;
    year: number;
    paidAt?: string | null;
    payrollCountry?: string | null;
    payrollCurrency?: string | null;
  };
}

export const PAYROLL_DOCUMENT_DISCLAIMER =
  'The platform provider is not liable for data entry errors, misinterpretations of local tax codes, or unauthorized adjustments.';

function addDisclaimerFooter(doc: jsPDF, notice: string): void {
  const lines = [notice, PAYROLL_DOCUMENT_DISCLAIMER].filter(Boolean);
  const pageW = doc.internal.pageSize.width;
  const pageH = doc.internal.pageSize.height;
  const lineHeight = 3.5;
  const startY = pageH - 4 - (lines.length - 1) * lineHeight;
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    doc.setTextColor(140, 140, 140);
    lines.forEach((line, idx) => {
      doc.text(line, pageW / 2, startY + idx * lineHeight, { align: 'center' });
    });
  }
}

function fmtNum(value: string | number | null | undefined): string {
  if (value == null) return '—';
  const n = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(n)) return '—';
  return n.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Round to 2dp — matches backend Decimal.js precision
function r2(n: number) {
  return Math.round(n * 100) / 100;
}

function payrollAllowanceRows(item: PayslipItem): Array<[string, number]> {
  if (item.allowanceItems?.length) {
    return item.allowanceItems
      .map((allowance) => [allowance.name, parseFloat(allowance.amount)] as [string, number])
      .filter(([, amount]) => amount > 0);
  }
  const rows: Array<[string, number]> = [];
  const transportAmount = parseFloat(item.transportAmount);
  const nonTransportAllowances = parseFloat(item.totalAllowances);
  if (transportAmount > 0) rows.push(['Transport Allowance', transportAmount]);
  if (nonTransportAllowances > 0) rows.push(['Allowances', nonTransportAllowances]);
  return rows;
}

function payrollDeductionRows(item: PayslipItem): Array<[string, number]> {
  if (item.deductionItems?.length) {
    return item.deductionItems
      .map((deduction) => [deduction.name, parseFloat(deduction.amount)] as [string, number])
      .filter(([, amount]) => amount > 0);
  }
  const otherDeductions = parseFloat(item.otherDeductions);
  return otherDeductions > 0 ? [['Deductions', otherDeductions]] : [];
}

function numberToWords(n: number): string {
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  if (n === 0) return 'Zero';

  function below1000(num: number): string {
    if (num === 0) return '';
    if (num < 20) return ones[num];
    if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 !== 0 ? ' ' + ones[num % 10] : '');
    return (
      ones[Math.floor(num / 100)] +
      ' Hundred' +
      (num % 100 !== 0 ? ' and ' + below1000(num % 100) : '')
    );
  }

  let rem = Math.floor(n);
  let result = '';
  if (rem >= 1000000) {
    result += below1000(Math.floor(rem / 1000000)) + ' Million ';
    rem %= 1000000;
  }
  if (rem >= 1000) {
    result += below1000(Math.floor(rem / 1000)) + ' Thousand ';
    rem %= 1000;
  }
  if (rem > 0) {
    if (result) result += 'and ';
    result += below1000(rem);
  }
  return result.trim();
}

function amountInWords(value: string | number, currency: string): string {
  const n = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(n) || n < 0) return '';
  const whole = Math.floor(n);
  const fractional = Math.round((n - whole) * 100);
  let words = `${numberToWords(whole)} ${currency}`;
  if (fractional > 0) words += ` ${numberToWords(fractional)}/100`;
  return words + ' Only';
}

function companyInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 5);
}

function payslipNumber(companyName: string, itemId: string): string {
  const initials = companyInitials(companyName) || 'PS';
  const suffix = itemId.replace(/-/g, '').slice(-6).toUpperCase();
  return `${initials}-${suffix}`;
}

/** The name a payslip file is saved under, without the extension. */
export function payslipFileName(
  employee: { firstName: string; lastName: string } | undefined,
  label: string,
): string {
  const who = employee ? `${employee.firstName}-${employee.lastName}` : 'payslip';
  return `payslip-${who}-${label}`;
}

/** Draws one payslip and returns the jsPDF document. The caller saves or outputs it. */
export function buildPayslipDoc(
  deps: PayslipPdfDeps,
  item: PayslipItem,
  label: string,
  company: PayslipCompanyInfo | string = '',
  employeeProfile?: PayslipEmployeeInfo,
  ytd?: PayslipYTD,
): jsPDF {
  const companyInfo: PayslipCompanyInfo = typeof company === 'string' ? { name: company } : company;
  const payrollCountry = item.payrollRun?.payrollCountry;
  const payrollCurrency = resolvePayrollCurrency(
    item.payrollRun?.payrollCurrency,
    item.payrollRun?.payrollCountry,
  );
  const payrollLabels = getPayrollLabels(payrollCountry);

  const doc = new deps.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.width;
  const M = 14; // margin
  const mid = pageW / 2;
  const lastAutoTable = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // ── Header ────────────────────────────────────────────────────────────────
  // Left: company name then branch location then contact
  let hy = 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(13, 31, 68);
  doc.text(companyInfo.name || 'Company', M, hy);
  hy += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);

  // Branch address line: "123 High St, Accra, Greater Accra, Ghana"
  if (employeeProfile) {
    const { branchAddress, branchCity, branchRegion, branchCountry } = employeeProfile;
    const cityRegion = [branchCity, branchRegion].filter(Boolean).join(', ');
    const addressLine = [branchAddress, cityRegion, branchCountry].filter(Boolean).join(', ');
    if (addressLine) {
      doc.text(addressLine, M, hy);
      hy += 4;
    }
  }

  const contactLine = [companyInfo.phone, companyInfo.email].filter(Boolean).join('  |  ');
  if (contactLine) {
    doc.text(contactLine, M, hy);
    hy += 4;
  }

  // Right: PAYSLIP title + meta
  const payPeriod = label;
  const payDate = item.payrollRun?.paidAt
    ? new Date(item.payrollRun.paidAt).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : item.payrollRun
      ? new Date(item.payrollRun.year, item.payrollRun.month, 0).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—';
  const psNo = payslipNumber(companyInfo.name, item.id);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(13, 31, 68);
  doc.text('PAYSLIP', pageW - M, 16, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);
  doc.text(`Pay Period: ${payPeriod}`, pageW - M, 23, { align: 'right' });
  doc.text(`Pay Date: ${payDate}`, pageW - M, 27, { align: 'right' });
  doc.text(`Payslip No: ${psNo}`, pageW - M, 31, { align: 'right' });

  // Divider
  const divY = Math.max(hy, 34) + 2;
  doc.setDrawColor(13, 31, 68);
  doc.setLineWidth(0.5);
  doc.line(M, divY, pageW - M, divY);
  doc.setLineWidth(0.2);

  // ── Employee info grid ────────────────────────────────────────────────────
  let y = divY + 6;
  // prefer the full profile passed in; fall back to the summary embedded in the item
  const emp: PayslipEmployeeInfo | undefined =
    employeeProfile ??
    (item.employee
      ? {
          firstName: item.employee.firstName,
          lastName: item.employee.lastName,
          employeeNumber: item.employee.employeeNumber,
          jobTitle: item.employee.jobTitle,
          department: item.employee.department ?? undefined,
          tinNumber: item.employee.tinNumber ?? undefined,
          ssnit: item.employee.ssnit ?? undefined,
          branchName: item.employee.branchName ?? undefined,
          bankName: item.employee.bankName ?? undefined,
          bankBranch: item.employee.bankBranch ?? undefined,
          bankAccountNumber: item.employee.bankAccountNumber ?? undefined,
        }
      : undefined);

  const labelStyle = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(40, 40, 40);
  };
  const valueStyle = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(60, 60, 60);
  };

  const infoRows: [string, string, string, string][] = [
    [
      'Employee Name:',
      emp ? `${emp.firstName} ${emp.lastName}` : '—',
      'Employee ID:',
      emp?.employeeNumber ?? '—',
    ],
    ['Role:', emp?.jobTitle ?? '—', 'Department:', emp?.department ?? '—'],
    ['TIN:', emp?.tinNumber ?? '—', `${payrollLabels.idLabel}:`, emp?.ssnit ?? '—'],
    ['Bank:', emp?.bankName ?? '—', 'Account No:', emp?.bankAccountNumber ?? '—'],
  ];
  if (emp?.bankBranch) {
    infoRows.push(['Bank Branch:', emp.bankBranch, 'Location:', emp?.branchName ?? '—']);
  } else if (emp?.branchName) {
    infoRows.push(['Location:', emp.branchName, '', '']);
  }

  const colW = (pageW - M * 2) / 2;
  const labelW = 28;

  for (const [l1, v1, l2, v2] of infoRows) {
    labelStyle();
    doc.text(l1, M, y);
    valueStyle();
    doc.text(v1, M + labelW, y);
    if (l2) {
      labelStyle();
      doc.text(l2, mid, y);
      valueStyle();
      doc.text(v2, mid + labelW, y);
    }
    y += 5.5;
  }

  y += 3;
  doc.setDrawColor(220, 220, 220);
  doc.line(M, y, pageW - M, y);
  y += 5;

  // ── Side-by-side earnings / deductions ───────────────────────────────────
  const tableW = colW - 2;
  const earningsStartY = y;

  const earningsRows: string[][] = [];
  if (parseFloat(item.basicSalary) > 0)
    earningsRows.push(['Basic Salary', fmtNum(item.basicSalary)]);
  if (parseFloat(item.commissionAmount ?? '0') > 0)
    earningsRows.push(['Commission', fmtNum(item.commissionAmount)]);
  payrollAllowanceRows(item).forEach(([name, amount]) => {
    earningsRows.push([name, fmtNum(amount)]);
  });
  if (parseFloat(item.overtimePay) > 0)
    earningsRows.push(['Overtime Pay', fmtNum(item.overtimePay)]);
  if (parseFloat(item.bonus) > 0) earningsRows.push(['Bonus / Incentive', fmtNum(item.bonus)]);
  if (parseFloat(item.thirteenthMonth) > 0)
    earningsRows.push(['13th Month', fmtNum(item.thirteenthMonth)]);

  const isBothPDF = item.compensationTypeSnapshot === 'SALARY_PLUS_COMMISSION';
  const isCommissionOnly = item.compensationTypeSnapshot === 'COMMISSION';
  const commissionTaxPDF = isBothPDF ? r2(parseFloat(item.commissionAmount ?? '0') * 0.1) : 0;
  const salaryPayePDF = isBothPDF ? r2(parseFloat(item.payeTax) - commissionTaxPDF) : 0;

  const deductionRows: string[][] = [];
  if (parseFloat(item.employeeSSNIT) > 0)
    deductionRows.push([payrollLabels.employeeLabel, fmtNum(item.employeeSSNIT)]);
  if (isBothPDF) {
    deductionRows.push(['Income Tax (PAYE)', fmtNum(salaryPayePDF)]);
    deductionRows.push(['Commission Tax (10%)', fmtNum(commissionTaxPDF)]);
  } else {
    deductionRows.push([
      isCommissionOnly
        ? 'Commission Tax (10%)'
        : item.taxPolicySnapshot === 'FIXED_AMOUNT'
          ? 'Income Tax (PAYE - Fixed)'
          : 'Income Tax (PAYE)',
      fmtNum(item.payeTax),
    ]);
  }
  if (parseFloat(item.tier3Employee) > 0)
    deductionRows.push(['Tier 3', fmtNum(item.tier3Employee)]);
  payrollDeductionRows(item).forEach(([name, amount]) => {
    deductionRows.push([name, fmtNum(amount)]);
  });

  const tableHeadStyles = {
    fillColor: [13, 31, 68] as [number, number, number],
    textColor: 255 as number,
    fontSize: 8,
    fontStyle: 'bold' as const,
  };
  const tableBodyStyles = { fontSize: 8 };
  const tableFootStyles = {
    fillColor: [235, 238, 245] as [number, number, number],
    textColor: [13, 31, 68] as [number, number, number],
    fontStyle: 'bold' as const,
    fontSize: 8,
  };

  // Earnings (left)
  deps.autoTable(doc, {
    startY: earningsStartY,
    head: [['EARNINGS', `Amount (${payrollCurrency})`]],
    body: earningsRows,
    foot: [['GROSS EARNINGS', fmtNum(item.grossSalary)]],
    showFoot: 'lastPage',
    headStyles: tableHeadStyles,
    bodyStyles: tableBodyStyles,
    footStyles: tableFootStyles,
    columnStyles: { 1: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.section === 'foot' && data.column.index === 1) data.cell.styles.halign = 'right';
    },
    margin: { left: M, right: M + tableW + 4 },
    tableWidth: tableW,
  });
  const earningsFinalY = lastAutoTable();

  // Deductions (right)
  deps.autoTable(doc, {
    startY: earningsStartY,
    head: [['DEDUCTIONS', `Amount (${payrollCurrency})`]],
    body: deductionRows,
    foot: [['TOTAL DEDUCTIONS', fmtNum(item.totalDeductions)]],
    showFoot: 'lastPage',
    headStyles: { ...tableHeadStyles, fillColor: [150, 40, 40] },
    bodyStyles: tableBodyStyles,
    footStyles: tableFootStyles,
    columnStyles: { 1: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.section === 'foot' && data.column.index === 1) data.cell.styles.halign = 'right';
    },
    margin: { left: M + tableW + 4, right: M },
    tableWidth: tableW,
  });
  const deductionsFinalY = lastAutoTable();

  y = Math.max(earningsFinalY, deductionsFinalY) + 6;

  // ── Net Pay in Words + Net Pay (one unified bar) ─────────────────────────
  const totalW = pageW - M * 2;
  const wordsW = totalW * 0.58;
  const netW = totalW - wordsW;
  const netBarH = 22;
  const splitX = M + wordsW;
  const overlap = 3; // hides inner rounded corners so the two halves look like one shape

  // Left half: light fill extended slightly past split to cover its right rounded corners
  doc.setFillColor(232, 237, 248);
  doc.roundedRect(M, y, wordsW + overlap, netBarH, 2, 2, 'F');

  // Right half: dark navy fill overlapping the right edge of the left half
  doc.setFillColor(13, 31, 68);
  doc.roundedRect(splitX - overlap, y, netW + overlap, netBarH, 2, 2, 'F');

  // Outer border over the whole bar
  doc.setDrawColor(190, 205, 230);
  doc.setLineWidth(0.3);
  doc.roundedRect(M, y, totalW, netBarH, 2, 2, 'S');
  doc.setLineWidth(0.2);

  // Left text: "Net Pay in Words:" + words
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  doc.text('Net Pay in Words:', M + 5, y + 7);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(50, 50, 50);
  const words = amountInWords(item.netSalary, payrollCurrency);
  const lines = doc.splitTextToSize(words, wordsW - 10) as string[];
  doc.text(lines.slice(0, 2), M + 5, y + 14);

  // Right text: NET PAY label + amount — right-aligned within the right box
  const rightEdge = M + totalW - 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(180, 200, 240);
  doc.text('NET PAY', rightEdge, y + 7, { align: 'right' });
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(formatMoney(item.netSalary, payrollCurrency, payrollCountry), rightEdge, y + 15, {
    align: 'right',
  });

  y += netBarH + 6;

  // ── Year-to-Date Summary ───────────────────────────────────────────────────
  if (ytd) {
    doc.setFillColor(13, 31, 68);
    doc.roundedRect(M, y, totalW, 7, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('YEAR-TO-DATE (YTD) SUMMARY', M + 4, y + 5);
    y += 10;

    const ytdCellW = totalW / 2;
    const ytdRows: [string, string, string, string][] = [
      [
        'YTD Gross Earnings',
        formatMoney(ytd.grossEarnings, payrollCurrency, payrollCountry),
        'YTD PAYE Tax',
        formatMoney(ytd.payeTax, payrollCurrency, payrollCountry),
      ],
      [
        `YTD ${payrollLabels.tabLabel} Contribution`,
        formatMoney(ytd.ssnitContribution, payrollCurrency, payrollCountry),
        'YTD Net Pay',
        formatMoney(ytd.netPay, payrollCurrency, payrollCountry),
      ],
    ];

    for (const [l1, v1, l2, v2] of ytdRows) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(40, 40, 40);
      doc.text(l1, M + 4, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.text(v1, M + ytdCellW - 4, y + 4, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.text(l2, M + ytdCellW + 4, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.text(v2, M + totalW - 4, y + 4, { align: 'right' });

      doc.setDrawColor(220, 220, 220);
      doc.line(M, y + 7, M + totalW, y + 7);
      y += 9;
    }
    y += 2;
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  const footerContact = companyInfo.email
    ? `  |  For queries contact HR: ${companyInfo.email}`
    : '';
  addDisclaimerFooter(
    doc,
    `This is a computer-generated payslip and does not require a signature.${footerContact}`,
  );

  return doc;
}
