import { DEFAULT_CURRENCY } from '@/lib/payroll-engine/constants';
import { amountToBill } from '@/lib/programmeBilling';
import type { ProgrammeSummary } from '@/lib/programmeSummary';
import type { Invoice, InvoiceLine, Programme } from '@/types/timesheet';

const toCents = (amount: number) => Math.round(amount * 100) / 100;

/**
 * The lines an invoice for a programme starts with: one named after the programme, for what it comes
 * to on its billing method.
 */
export function programmeInvoiceLines(
  programme: Programme,
  summary: ProgrammeSummary,
): InvoiceLine[] {
  const amount = toCents(amountToBill(programme, summary));
  return [{ name: programme.name, amount, programmeId: programme.id }];
}

export const invoiceTotal = (lines: InvoiceLine[]) =>
  toCents(lines.reduce((sum, l) => sum + l.amount, 0));

/** The next number after the highest "INV-0001" style one used. */
export function nextInvoiceNumber(invoices: Invoice[]): string {
  const highest = invoices.reduce((max, invoice) => {
    const digits = /^INV-(\d+)$/i.exec(invoice.number)?.[1];
    return digits ? Math.max(max, Number(digits)) : max;
  }, 0);
  return `INV-${String(highest + 1).padStart(4, '0')}`;
}

/** What has been invoiced for a programme. Only GHS invoices, as another currency can't be added to it. */
export function invoicedAmount(invoices: Invoice[], programmeId: string): number {
  return invoiceTotal(
    invoices
      .filter((i) => i.currency === DEFAULT_CURRENCY)
      .flatMap((i) => i.lines)
      .filter((l) => l.programmeId === programmeId),
  );
}
