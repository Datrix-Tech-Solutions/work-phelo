import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { buildPayslipDoc, formatMoney, payslipFileName, type PayslipItem } from './payslip';

const item: PayslipItem = {
  id: '11111111-2222-3333-4444-555555abcdef',
  basicSalary: '5000.00',
  commissionAmount: '0',
  transportAmount: '0',
  totalAllowances: '0',
  otherDeductions: '0',
  overtimePay: '0',
  bonus: '0',
  thirteenthMonth: '0',
  grossSalary: '5300.00',
  employeeSSNIT: '275.00',
  tier3Employee: '0',
  payeTax: '600.00',
  totalDeductions: '1075.00',
  netSalary: '4225.00',
  allowanceItems: [{ name: 'Housing Allowance', amount: '300.00' }],
  deductionItems: [{ name: 'Staff loan', amount: '200.00' }],
  employee: {
    firstName: 'Ama',
    lastName: 'Mensah',
    employeeNumber: 'E-001',
    jobTitle: 'Accountant',
  },
  payrollRun: { month: 3, year: 2026, payrollCountry: 'GH', payrollCurrency: 'GHS' },
};

describe('buildPayslipDoc', () => {
  it('draws a one-page PDF from plain data', () => {
    const doc = buildPayslipDoc({ jsPDF, autoTable }, item, 'March-2026', { name: 'Acme Ltd' });
    const bytes = Buffer.from(doc.output('arraybuffer'));
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it('includes the year-to-date block only when figures are passed', () => {
    const without = buildPayslipDoc({ jsPDF, autoTable }, item, 'March-2026', 'Acme Ltd');
    const withYtd = buildPayslipDoc(
      { jsPDF, autoTable },
      item,
      'March-2026',
      'Acme Ltd',
      undefined,
      {
        grossEarnings: 15900,
        ssnitContribution: 825,
        payeTax: 1800,
        netPay: 12675,
      },
    );
    expect(Buffer.from(withYtd.output('arraybuffer')).length).toBeGreaterThan(
      Buffer.from(without.output('arraybuffer')).length,
    );
  });

  it('formats money and names files the same on every platform', () => {
    expect(formatMoney('4225', 'ghs', 'GH')).toBe('GHS 4,225.00');
    expect(payslipFileName(item.employee, 'March-2026')).toBe('payslip-Ama-Mensah-March-2026');
  });
});
