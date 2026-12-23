import type { PayrollRunDetail, PayrollItem, AllowanceType } from '@/types/hr';
import type { PayslipCompanyInfo, PayslipEmployeeInfo, PayslipYTD } from '@/types/payroll';
export type { PayslipCompanyInfo, PayslipEmployeeInfo, PayslipYTD };
import {
  formatPayrollMoney,
  getPayrollLabels,
  resolvePayrollCurrency,
  normalizePayrollCountry,
  itemTierAmount,
} from '@/lib/payrollDisplay';
import type { SearchSelectOption } from '@/components/atoms/SearchSelect';
import { addDisclaimerFooter } from '@/lib/pdfDisclaimer';
import { buildPayslipDoc, payslipFileName } from '@/lib/payslip-pdf';

export const MONTH_NAMES = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function payrollMonthLabel(month: number, year: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** Shared month options for SearchSelect / select fields across payroll UI. */
export const MONTH_OPTIONS = MONTH_NAMES.slice(1).map((label, i) => ({
  value: String(i + 1),
  label,
}));

// ── Allowance type lists ───────────────────────────────────────────────────────

/** Options for allowance-type SearchSelects (payroll items & company policy forms). */
export const ALLOWANCE_TYPE_OPTIONS: { value: AllowanceType; label: string }[] = [
  { value: 'TRANSPORT', label: 'Transport' },
  { value: 'HOUSING', label: 'Housing' },
  { value: 'MEDICAL', label: 'Medical' },
  { value: 'CLOTHING', label: 'Clothing' },
  { value: 'OTHER', label: 'Other' },
];

/** Human-readable label for each allowance type. */
export const ALLOWANCE_TYPE_LABEL: Record<AllowanceType, string> = {
  TRANSPORT: 'Transport',
  HOUSING: 'Housing',
  MEDICAL: 'Medical',
  CLOTHING: 'Clothing',
  OTHER: 'Other',
};

/** Tailwind badge classes for each allowance type. */
export const ALLOWANCE_TYPE_COLOR: Record<AllowanceType, string> = {
  TRANSPORT: 'bg-orange-50 text-orange-600',
  HOUSING: 'bg-blue-50 text-blue-600',
  MEDICAL: 'bg-emerald-50 text-emerald-600',
  CLOTHING: 'bg-purple-50 text-purple-600',
  OTHER: 'bg-gray-100 text-gray-500',
};

/** Preset allowance name suggestions used in the payroll items panel. */
export const COMMON_ALLOWANCE_NAMES: SearchSelectOption[] = [
  { value: 'Transport Allowance', label: 'Transport Allowance' },
  { value: 'Housing Allowance', label: 'Housing Allowance' },
  { value: 'Medical Allowance', label: 'Medical Allowance' },
  { value: 'Lunch Allowance', label: 'Lunch Allowance' },
  { value: 'Fuel Allowance', label: 'Fuel Allowance' },
  { value: 'Entertainment Allowance', label: 'Entertainment Allowance' },
  { value: 'Communication Allowance', label: 'Communication Allowance' },
  { value: '__other__', label: 'Other' },
];

function fmtNum(value: string | number | null | undefined): string {
  if (value == null) return '—';
  const n = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function payrollCurrencyForItem(item: PayrollItem): string {
  return resolvePayrollCurrency(item.payrollRun?.payrollCurrency, item.payrollRun?.payrollCountry);
}

function payrollCurrencyForRun(detail: PayrollRunDetail): string {
  return resolvePayrollCurrency(detail.payrollCurrency, detail.payrollCountry);
}

function payrollAllowanceRows(item: PayrollItem): Array<[string, number]> {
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

function payrollDeductionRows(item: PayrollItem): Array<[string, number]> {
  if (item.deductionItems?.length) {
    return item.deductionItems
      .map((deduction) => [deduction.name, parseFloat(deduction.amount)] as [string, number])
      .filter(([, amount]) => amount > 0);
  }

  const otherDeductions = parseFloat(item.otherDeductions);
  return otherDeductions > 0 ? [['Deductions', otherDeductions]] : [];
}

function lineItemsSummary(rows: Array<[string, number]>, fallback: string | number): string {
  if (rows.length === 0) return fmtNum(fallback);
  return rows.map(([name, amount]) => `${name}: ${fmtNum(amount)}`).join('; ');
}

function sumLineItems(rows: Array<[string, number]>, fallback: string | number): number {
  if (rows.length > 0) return rows.reduce((sum, [, amount]) => sum + amount, 0);
  const value = typeof fallback === 'string' ? parseFloat(fallback) : fallback;
  return Number.isFinite(value) ? value : 0;
}

// Round to 2dp — matches backend Decimal.js precision
function r2(n: number) {
  return Math.round(n * 100) / 100;
}

function triggerCSV(filename: string, rows: string[][]): void {
  const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadPayrollPDFFormat(
  detail: PayrollRunDetail,
  label: string,
  format: 'bank' | 'full' = 'full',
  companyName = '',
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const { autoTable } = await import('jspdf-autotable');

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  let headerY = 16;
  if (companyName) {
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text(companyName, 14, headerY);
    headerY += 7;
  }

  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('Payroll Report', 14, headerY);
  headerY += 7;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(label, 14, headerY);
  doc.setTextColor(0, 0, 0);

  const payrollLabels = getPayrollLabels(detail.payrollCountry);
  const isGhana = normalizePayrollCountry(detail.payrollCountry) === 'GH';
  const startY = companyName ? 37 : 30;

  // r2 is module-scoped below — no need to redefine here

  // Derive salary-only figures for SALARY_PLUS_COMMISSION items
  function salarySectionFigs(item: PayrollItem) {
    if (item.compensationTypeSnapshot !== 'SALARY_PLUS_COMMISSION') return null;
    const commission = parseFloat(item.commissionAmount);
    const commissionTax = r2(commission * 0.1);
    return {
      gross: parseFloat(item.grossSalary) - commission,
      paye: r2(parseFloat(item.payeTax) - commissionTax),
      net: r2(parseFloat(item.netSalary) - (commission - commissionTax)),
    };
  }

  // Derive commission-only figures for commission section
  function commissionSectionFigs(item: PayrollItem) {
    const commission = parseFloat(item.commissionAmount);
    if (item.compensationTypeSnapshot === 'SALARY_PLUS_COMMISSION') {
      const tax = r2(commission * 0.1);
      return {
        commission,
        allowances: 0,
        deductions: 0,
        gross: commission,
        tax,
        net: r2(commission - tax),
      };
    }
    return {
      commission,
      allowances: sumLineItems(payrollAllowanceRows(item), parseFloat(item.totalAllowances)),
      deductions: sumLineItems(payrollDeductionRows(item), parseFloat(item.otherDeductions)),
      gross: parseFloat(item.grossSalary),
      tax: parseFloat(item.payeTax),
      net: parseFloat(item.netSalary),
    };
  }

  const sharedTableStyles = {
    headStyles: {
      fillColor: [13, 31, 68] as [number, number, number],
      textColor: 255 as unknown as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 8,
    },
    bodyStyles: { fontSize: 8 },
    footStyles: {
      fillColor: [240, 242, 247] as [number, number, number],
      textColor: [13, 31, 68] as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: [248, 249, 250] as [number, number, number] },
    showFoot: 'lastPage' as const,
  };

  function sectionLabel(text: string, y: number) {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 100, 100);
    doc.text(text, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
  }

  function lastTableY(): number {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (doc as any).lastAutoTable?.finalY ?? startY + 20;
  }

  if (format === 'bank') {
    const head = [
      ['Employee', 'Employee Number', 'Bank Name', 'Bank Branch', 'Account Number', 'Net Salary'],
    ];
    const body = detail.items.map((item) => [
      item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : '',
      item.employee?.employeeNumber ?? '',
      item.employee?.bankName ?? '',
      item.employee?.bankBranch ?? '',
      item.employee?.bankAccountNumber ?? '',
      fmtNum(item.netSalary),
    ]);
    const foot = [
      [
        'TOTAL',
        '',
        '',
        '',
        '',
        fmtNum(detail.items.reduce((s, i) => s + parseFloat(i.netSalary || '0'), 0)),
      ],
    ];

    autoTable(doc, {
      startY,
      head,
      body,
      foot,
      ...sharedTableStyles,
      columnStyles: { 5: { halign: 'right' as const, fontStyle: 'bold' as const } },
      didParseCell: (data) => {
        if (data.section === 'foot' && data.column.index === 5) data.cell.styles.halign = 'right';
      },
    });
  } else {
    const salaryItems = detail.items.filter((i) => i.compensationTypeSnapshot !== 'COMMISSION');
    const commissionItems = detail.items.filter((i) => i.compensationTypeSnapshot !== 'SALARY');
    const hasBoth = salaryItems.length > 0 && commissionItems.length > 0;
    let currentY = startY;

    // ── Salary section ─────────────────────────────────────────────────────────
    if (salaryItems.length > 0) {
      if (hasBoth) {
        sectionLabel('SALARY', currentY);
        currentY += 5;
      }

      const ssnitHeaders = isGhana
        ? ['Tier 1 (0.5%)', 'Tier 2 (5%)']
        : [payrollLabels.employeeLabel];
      const salaryHead = [
        [
          'Employee',
          'Employee Number',
          'Basic Salary',
          'Allowances',
          'Gross',
          ...ssnitHeaders,
          'PAYE',
          'Deductions',
          'Net Salary',
        ],
      ];

      const salaryBody = salaryItems.map((item) => {
        const s = salarySectionFigs(item);
        const allowances = sumLineItems(
          payrollAllowanceRows(item),
          parseFloat(item.totalAllowances),
        );
        const deductions = sumLineItems(
          payrollDeductionRows(item),
          parseFloat(item.otherDeductions),
        );
        const ssnitVals = isGhana
          ? [fmtNum(itemTierAmount(item, 1)), fmtNum(itemTierAmount(item, 2))]
          : [fmtNum(item.employeeSSNIT)];
        return [
          item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : '',
          item.employee?.employeeNumber ?? '',
          fmtNum(item.basicSalary),
          fmtNum(allowances),
          fmtNum(s ? s.gross : parseFloat(item.grossSalary)),
          ...ssnitVals,
          fmtNum(s ? s.paye : parseFloat(item.payeTax)),
          fmtNum(deductions),
          fmtNum(s ? s.net : parseFloat(item.netSalary)),
        ];
      });

      const st = {
        basicSalary: salaryItems.reduce((a, i) => a + parseFloat(i.basicSalary || '0'), 0),
        allowances: salaryItems.reduce(
          (a, i) => a + sumLineItems(payrollAllowanceRows(i), parseFloat(i.totalAllowances)),
          0,
        ),
        gross: salaryItems.reduce((a, i) => {
          const s = salarySectionFigs(i);
          return a + (s ? s.gross : parseFloat(i.grossSalary));
        }, 0),
        tier1: isGhana ? salaryItems.reduce((a, i) => a + itemTierAmount(i, 1), 0) : 0,
        tier2: isGhana ? salaryItems.reduce((a, i) => a + itemTierAmount(i, 2), 0) : 0,
        ssnit: !isGhana
          ? salaryItems.reduce((a, i) => a + parseFloat(i.employeeSSNIT || '0'), 0)
          : 0,
        paye: salaryItems.reduce((a, i) => {
          const s = salarySectionFigs(i);
          return a + (s ? s.paye : parseFloat(i.payeTax || '0'));
        }, 0),
        deductions: salaryItems.reduce(
          (a, i) => a + sumLineItems(payrollDeductionRows(i), parseFloat(i.otherDeductions)),
          0,
        ),
        net: salaryItems.reduce((a, i) => {
          const s = salarySectionFigs(i);
          return a + (s ? s.net : parseFloat(i.netSalary || '0'));
        }, 0),
      };
      const ssnitTotals = isGhana ? [fmtNum(st.tier1), fmtNum(st.tier2)] : [fmtNum(st.ssnit)];
      const salaryFoot = [
        [
          'TOTAL',
          '',
          fmtNum(st.basicSalary),
          fmtNum(st.allowances),
          fmtNum(st.gross),
          ...ssnitTotals,
          fmtNum(st.paye),
          fmtNum(st.deductions),
          fmtNum(st.net),
        ],
      ];

      const totalCols = salaryHead[0].length;
      const salaryNumericCols = Array.from({ length: totalCols - 2 }, (_, i) => i + 2);
      const salaryLastCol = totalCols - 1;

      autoTable(doc, {
        startY: currentY,
        head: salaryHead,
        body: salaryBody,
        foot: salaryFoot,
        ...sharedTableStyles,
        columnStyles: Object.fromEntries(
          salaryNumericCols.map((i) => [
            i,
            {
              halign: 'right' as const,
              fontStyle: i === salaryLastCol ? ('bold' as const) : ('normal' as const),
            },
          ]),
        ),
        didParseCell: (data) => {
          if (data.section === 'foot' && salaryNumericCols.includes(data.column.index)) {
            data.cell.styles.halign = 'right';
          }
        },
      });

      currentY = lastTableY() + (hasBoth ? 10 : 0);
    }

    // ── Commission section ──────────────────────────────────────────────────────
    if (commissionItems.length > 0) {
      if (hasBoth) {
        sectionLabel('COMMISSION', currentY);
        currentY += 5;
      }

      const commHead = [
        [
          'Employee',
          'Employee Number',
          'Commission',
          'Allowances',
          'Deductions',
          'Gross',
          'Tax (10%)',
          'Net Pay',
        ],
      ];

      const commBody = commissionItems.map((item) => {
        const c = commissionSectionFigs(item);
        return [
          item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : '',
          item.employee?.employeeNumber ?? '',
          fmtNum(c.commission),
          fmtNum(c.allowances),
          fmtNum(c.deductions),
          fmtNum(c.gross),
          fmtNum(c.tax),
          fmtNum(c.net),
        ];
      });

      const ct = commissionItems.reduce(
        (acc, item) => {
          const c = commissionSectionFigs(item);
          return {
            commission: acc.commission + c.commission,
            allowances: acc.allowances + c.allowances,
            deductions: acc.deductions + c.deductions,
            gross: acc.gross + c.gross,
            tax: acc.tax + c.tax,
            net: acc.net + c.net,
          };
        },
        { commission: 0, allowances: 0, deductions: 0, gross: 0, tax: 0, net: 0 },
      );
      const commFoot = [
        [
          'TOTAL',
          '',
          fmtNum(ct.commission),
          fmtNum(ct.allowances),
          fmtNum(ct.deductions),
          fmtNum(ct.gross),
          fmtNum(ct.tax),
          fmtNum(ct.net),
        ],
      ];

      autoTable(doc, {
        startY: currentY,
        head: commHead,
        body: commBody,
        foot: commFoot,
        ...sharedTableStyles,
        columnStyles: {
          2: { halign: 'right' as const },
          3: { halign: 'right' as const },
          4: { halign: 'right' as const },
          5: { halign: 'right' as const },
          6: { halign: 'right' as const },
          7: { halign: 'right' as const, fontStyle: 'bold' as const },
        },
        didParseCell: (data) => {
          if (data.section === 'foot' && [2, 3, 4, 5, 6, 7].includes(data.column.index)) {
            data.cell.styles.halign = 'right';
          }
        },
      });
    }
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(
      `Page ${i} of ${pageCount}`,
      doc.internal.pageSize.width - 14,
      doc.internal.pageSize.height - 8,
      { align: 'right' },
    );
  }

  addDisclaimerFooter(
    doc,
    'This is a computer-generated payroll report and does not require a signature.',
  );

  doc.save(`payroll-${format}-${label}.pdf`);
}

export async function downloadPayslipPDF(
  item: PayrollItem,
  label: string,
  company: PayslipCompanyInfo | string = '',
  employeeProfile?: PayslipEmployeeInfo,
  ytd?: PayslipYTD,
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const { autoTable } = await import('jspdf-autotable');
  // The layout is shared with the server, which emails payslips from the same code.
  const doc = buildPayslipDoc({ jsPDF, autoTable }, item, label, company, employeeProfile, ytd);
  const employee = employeeProfile ?? item.employee;
  doc.save(`${payslipFileName(employee, label)}.pdf`);
}

export function downloadPayrollBankFormat(
  detail: PayrollRunDetail,
  label: string,
  companyName = '',
): void {
  const currency = payrollCurrencyForRun(detail);
  const headers = [
    'Employee',
    'Employee Number',
    'Bank Name',
    'Bank Branch',
    'Account Number',
    `Net Salary (${currency})`,
  ];
  const rows = detail.items.map((item) => [
    item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : '',
    item.employee?.employeeNumber ?? '',
    item.employee?.bankName ?? '',
    item.employee?.bankBranch ?? '',
    item.employee?.bankAccountNumber ?? '',
    fmtNum(item.netSalary),
  ]);
  const meta = companyName ? [[companyName], [`Payroll Report — ${label}`], []] : [];
  triggerCSV(`payroll-bank-${label}.csv`, [...meta, headers, ...rows]);
}

export function downloadPayrollFullFormat(
  detail: PayrollRunDetail,
  label: string,
  companyName = '',
): void {
  const payrollLabels = getPayrollLabels(detail.payrollCountry);
  const currency = payrollCurrencyForRun(detail);
  const headers = [
    'Employee',
    'Employee Number',
    'Job Title',
    `Basic Salary (${currency})`,
    `Commission (${currency})`,
    `Allowances (${currency})`,
    `Gross Salary (${currency})`,
    `${payrollLabels.employeeLabel} (${currency})`,
    `${payrollLabels.employerLabel} (${currency})`,
    'PAYE',
    `Deductions (${currency})`,
    `Net Salary (${currency})`,
  ];
  const rows = detail.items.map((item) => [
    item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : '',
    item.employee?.employeeNumber ?? '',
    item.employee?.jobTitle ?? '',
    fmtNum(item.basicSalary),
    fmtNum(item.commissionAmount ?? 0),
    lineItemsSummary(payrollAllowanceRows(item), item.totalAllowances),
    fmtNum(item.grossSalary),
    fmtNum(item.employeeSSNIT),
    fmtNum(item.employerSSNIT),
    fmtNum(item.payeTax),
    lineItemsSummary(payrollDeductionRows(item), item.otherDeductions),
    fmtNum(item.netSalary),
  ]);
  const meta = companyName ? [[companyName], [`Payroll Report — ${label}`], []] : [];
  triggerCSV(`payroll-full-${label}.csv`, [...meta, headers, ...rows]);
}

export async function downloadTAXFormPDF(
  payslips: PayrollItem[],
  year: number,
  company: PayslipCompanyInfo,
  employee?: PayslipEmployeeInfo,
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const { autoTable } = await import('jspdf-autotable');

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.width;
  const pageH = doc.internal.pageSize.height;
  const M = 10;
  const cW = pageW - M * 2;
  let y = M;

  const navy: [number, number, number] = [13, 31, 68];
  const lastY = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  const byMonth: Record<number, PayrollItem> = {};
  payslips
    .filter((p) => p.payrollRun?.year === year)
    .forEach((p) => {
      if (p.payrollRun) byMonth[p.payrollRun.month] = p;
    });
  const primaryPayslip = Object.values(byMonth)[0] ?? payslips[0];
  const payrollCountry = primaryPayslip?.payrollRun?.payrollCountry;
  const payrollCurrency = primaryPayslip ? payrollCurrencyForItem(primaryPayslip) : 'GHS';
  const payrollLabels = getPayrollLabels(payrollCountry);

  const getField = (item: PayrollItem, key: string): string => {
    return (item as unknown as Record<string, string>)[key] ?? '0';
  };

  // ── Header ────────────────────────────────────────────────────────────────
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...navy);
  doc.text(company.name || 'EMPLOYER', M, y + 7);

  const contactParts: string[] = [];
  if (company.phone) contactParts.push(company.phone);
  if (company.email) contactParts.push(company.email);
  const contactLine = contactParts.join('  |  ');
  if (contactLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 80);
    doc.text(contactLine, M, y + 13);
  }

  const rightEdgeX = M + cW;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...navy);
  doc.text('TAX FORM', rightEdgeX, y + 7, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(60, 60, 60);
  doc.text('EMPLOYEE TAX DEDUCTION CARD', rightEdgeX, y + 13, { align: 'right' });
  doc.text('Employee tax deduction summary', rightEdgeX, y + 18, {
    align: 'right',
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...navy);
  doc.text(`Year of Assessment: ${year}`, rightEdgeX, y + 24, { align: 'right' });

  y += 28;
  doc.setDrawColor(200, 200, 210);
  doc.setLineWidth(0.3);
  doc.line(M, y, M + cW, y);
  y += 4;

  // ── Section header helper ─────────────────────────────────────────────────
  const sectionHeader = (letter: string, title: string) => {
    doc.setFillColor(...navy);
    doc.rect(M, y, cW, 6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(`${letter}   ${title}`, M + 3, y + 4.5);
    y += 8;
  };

  // ── Field drawing helpers ─────────────────────────────────────────────────
  const drawLabelValue = (
    label: string,
    value: string | undefined | null,
    x: number,
    fy: number,
    totalW: number,
    labelW: number,
  ) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 100, 100);
    doc.text(label, x, fy + 4.5);
    const valX = x + labelW;
    const valW = totalW - labelW;
    const val = value ?? '';
    if (val) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(20, 20, 20);
      const truncated = (doc.splitTextToSize(val, valW) as string[])[0];
      doc.text(truncated, valX, fy + 4.5);
    } else {
      doc.setDrawColor(140, 140, 140);
      doc.setLineWidth(0.2);
      doc.line(valX, fy + 5.5, x + totalW, fy + 5.5);
    }
  };

  const fieldH = 7;
  const halfW = cW / 2 - 2;

  // ── Section A: Employer Details ───────────────────────────────────────────
  sectionHeader('A', 'EMPLOYER DETAILS');
  drawLabelValue('Employer Name:', company.name, M, y, halfW, 30);
  drawLabelValue('Contact:', contactLine || undefined, M + halfW + 4, y, halfW, 22);
  y += fieldH;
  drawLabelValue('Employer TIN:', undefined, M, y, halfW, 30);
  drawLabelValue('GRA District Office:', undefined, M + halfW + 4, y, halfW, 38);
  y += fieldH + 3;

  // ── Section B: Employee Details ───────────────────────────────────────────
  sectionHeader('B', 'EMPLOYEE DETAILS');
  const qW = cW / 4 - 1;
  const empFullName = employee ? `${employee.firstName} ${employee.lastName}` : undefined;
  const bankText =
    employee?.bankName && employee.bankBranch
      ? `${employee.bankName} (${employee.bankBranch})`
      : (employee?.bankName ?? undefined);

  drawLabelValue('Name:', empFullName, M, y, qW, 14);
  drawLabelValue('Employee ID:', employee?.employeeNumber, M + qW + 1, y, qW, 22);
  drawLabelValue('Job Title:', employee?.jobTitle, M + (qW + 1) * 2, y, qW, 18);
  drawLabelValue('TIN:', employee?.tinNumber, M + (qW + 1) * 3, y, qW, 10);
  y += fieldH;
  drawLabelValue(`${payrollLabels.idLabel}:`, employee?.ssnit, M, y, qW, 18);
  drawLabelValue('Department:', employee?.department, M + qW + 1, y, qW, 22);
  drawLabelValue('Bank:', bankText, M + (qW + 1) * 2, y, qW, 14);
  drawLabelValue('Account No:', employee?.bankAccountNumber, M + (qW + 1) * 3, y, qW, 22);
  y += fieldH + 3;

  // ── Section C: Monthly Earnings and Deductions ────────────────────────────
  sectionHeader('C', `MONTHLY EARNINGS AND DEDUCTIONS (Amount in ${payrollCurrency})`);

  const shortMonths = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const descColW = 38;
  const remW = cW - descColW;
  const mColW = parseFloat((remW / 13).toFixed(2));

  const cellRowDefs = [
    { key: 'basicSalary', label: 'Basic Salary' },
    { key: 'commissionAmount', label: 'Commission' },
    { key: 'grossSalary', label: 'Gross Earnings' },
    { key: 'employeeSSNIT', label: payrollLabels.employeeLabel },
    { key: 'taxableIncome', label: 'Taxable Income' },
    { key: 'payeTax', label: 'Income Tax (PAYE)' },
    { key: 'totalDeductions', label: 'Total Deductions' },
    { key: 'netSalary', label: 'Net Pay' },
  ];

  const tableBody = cellRowDefs.map(({ key, label }) => {
    const monthVals = shortMonths.map((_, i) => {
      const p = byMonth[i + 1];
      return p ? fmtNum(getField(p, key)) : '';
    });
    const rowTotal = shortMonths.reduce((sum, _, i) => {
      const p = byMonth[i + 1];
      return sum + (p ? parseFloat(getField(p, key)) || 0 : 0);
    }, 0);
    const hasAny = monthVals.some((v) => v !== '');
    return [label, ...monthVals, hasAny ? fmtNum(rowTotal) : ''];
  });

  autoTable(doc, {
    startY: y,
    head: [['', ...shortMonths, 'Total']],
    body: tableBody,
    headStyles: {
      fillColor: [230, 235, 245] as [number, number, number],
      textColor: navy,
      fontSize: 6,
      fontStyle: 'bold',
      halign: 'center',
      cellPadding: 1.5,
    },
    bodyStyles: { fontSize: 6, halign: 'right', cellPadding: 1.5 },
    columnStyles: {
      0: { halign: 'left', cellWidth: descColW },
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, { cellWidth: mColW }])),
      13: {
        cellWidth: mColW,
        fontStyle: 'bold',
        fillColor: [230, 235, 245] as [number, number, number],
        textColor: navy,
      },
    },
    alternateRowStyles: { fillColor: [248, 249, 252] as [number, number, number] },
    willDrawCell: (data) => {
      if (data.section === 'body' && data.column.index > 0 && data.cell.raw === '') {
        const { x, y: cy, height: ch, width: cw } = data.cell;
        doc.setDrawColor(180, 180, 180);
        doc.setLineWidth(0.15);
        doc.line(x + 1, cy + ch - 1.5, x + cw - 1, cy + ch - 1.5);
      }
    },
    margin: { left: M, right: M },
    tableWidth: cW,
  });

  y = lastY() + 4;

  if (y > pageH - 55) {
    doc.addPage();
    y = M;
  }

  // ── Section D: Annual Summary ─────────────────────────────────────────────
  sectionHeader('D', 'ANNUAL SUMMARY');

  const annualTotals = cellRowDefs.map(({ key, label }) => ({
    label,
    total: shortMonths.reduce((sum, _, i) => {
      const p = byMonth[i + 1];
      return sum + (p ? parseFloat(getField(p, key)) || 0 : 0);
    }, 0),
  }));

  const dHalfW = cW / 2 - 4;
  const dLabelW = 44;

  for (let i = 0; i < annualTotals.length; i += 2) {
    const left = annualTotals[i];
    const right = annualTotals[i + 1];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(60, 60, 60);
    doc.text(`${left.label}:`, M, y + 4.5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      left.total > 0 ? formatPayrollMoney(left.total, payrollCurrency, payrollCountry) : '—',
      M + dLabelW + dHalfW - dLabelW,
      y + 4.5,
      { align: 'right' },
    );

    if (right) {
      const rx = M + dHalfW + 6;
      doc.setFont('helvetica', 'bold');
      doc.text(`${right.label}:`, rx, y + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.text(
        right.total > 0 ? formatPayrollMoney(right.total, payrollCurrency, payrollCountry) : '—',
        rx + dHalfW - dLabelW + dLabelW,
        y + 4.5,
        { align: 'right' },
      );
    }

    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.15);
    doc.line(M, y + 6.5, M + cW, y + 6.5);
    y += 8;
  }

  y += 3;

  if (y > pageH - 45) {
    doc.addPage();
    y = M;
  }

  // ── Section E: Reliefs and Allowances (omitted — not tracked by system) ──

  sectionHeader('E', 'RELIEFS AND ALLOWANCES (For Reference Only)');
  const reliefs = [
    `Personal Relief (${payrollCurrency})`,
    'Marriage/Responsibility Relief',
    'Child Education Relief',
    'Old Age / Disability Relief',
    'Aged Dependent Relative Relief',
    'Self-Education Relief',
  ];
  const relColW = cW / 3 - 2;
  for (let i = 0; i < reliefs.length; i += 3) {
    const row = reliefs.slice(i, i + 3);
    for (let j = 0; j < row.length; j++) {
      const rx = M + j * (relColW + 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(60, 60, 60);
      doc.text(`${row[j]}:`, rx, y + 4.5);
      doc.setDrawColor(140, 140, 140);
      doc.setLineWidth(0.2);
      doc.line(rx + relColW - 28, y + 5.5, rx + relColW, y + 5.5);
    }
    y += 8;
  }
  y += 3;

  if (y > pageH - 35) {
    doc.addPage();
    y = M;
  }

  // ── Section F: Certification and Declaration ──────────────────────────────
  sectionHeader('F', 'CERTIFICATION AND DECLARATION');

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(60, 60, 60);
  const declaration =
    'I hereby certify that the information given in this form is correct and complete to the best of my knowledge and belief.';
  const declLines = doc.splitTextToSize(declaration, cW) as string[];
  doc.text(declLines, M, y + 4);
  y += declLines.length * 4 + 8;

  const sigW = cW / 3 - 4;
  const sigs = [
    { label: "Employer's Signature", sub: 'Name & Designation' },
    { label: 'Date', sub: '' },
    { label: 'Official Stamp / Seal', sub: '' },
  ];

  for (let i = 0; i < sigs.length; i++) {
    const sx = M + i * (sigW + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(80, 80, 80);
    doc.text(`${sigs[i].label}:`, sx, y + 4);
    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(0.25);
    doc.line(sx, y + 10, sx + sigW, y + 10);
    if (sigs[i].sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(140, 140, 140);
      doc.text(sigs[i].sub, sx, y + 14);
    }
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  addDisclaimerFooter(
    doc,
    'GRA Helpline: 0800-900-110 (Toll Free)  |  www.gra.gov.gh  |  This form is for official tax reporting purposes only.',
  );

  const empSuffix = employee ? `${employee.lastName}-${employee.firstName}` : 'employee';
  doc.save(`TAX-Form-${empSuffix}-${year}.pdf`);
}
