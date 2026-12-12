import {
  REPORT_ROW_CAP,
  ReportDataset,
  ReportRow,
  dateRange,
  humanizeEnum,
  label,
} from '@work-phelo/report-engine';
import {
  AccountingPayableStatus,
  AccountingReceivableStatus,
  JournalStatus,
} from '../../../prisma/generated/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingPermission as P } from '../accounting.permissions';

/** What a loader reads with. Accounting data is the company's, so there is no row-level scoping. */
export interface AnalyticsSource {
  prisma: PrismaService;
}

export type AnalyticsDataset = ReportDataset<AnalyticsSource>;

const money = (value: { toString(): string } | null | undefined) =>
  value === null || value === undefined ? null : Number(value);

/** The same journals the financial reports count: posted ones, including those since reversed. */
const REPORTED_JOURNALS = [JournalStatus.POSTED, JournalStatus.REVERSED];

const ledgerDataset: AnalyticsDataset = {
  key: 'accounting.ledger',
  label: 'General ledger',
  description:
    'Posted journal lines by account, category, cost centre and period, in the base currency.',
  requires: [P.LEDGER_VIEW],
  dateField: 'date',
  fields: [
    { key: 'account', label: 'Account', kind: 'category' },
    { key: 'category', label: 'Account category', kind: 'category' },
    { key: 'classification', label: 'Classification', kind: 'category' },
    { key: 'group', label: 'Account group', kind: 'category' },
    { key: 'costCentre', label: 'Cost centre', kind: 'category' },
    { key: 'period', label: 'Fiscal period', kind: 'category' },
    { key: 'journalType', label: 'Journal type', kind: 'category' },
    { key: 'source', label: 'Source', kind: 'category' },
    { key: 'status', label: 'Journal status', kind: 'category' },
    { key: 'journalNumber', label: 'Journal number', kind: 'text' },
    { key: 'description', label: 'Description', kind: 'text' },
    { key: 'date', label: 'Date', kind: 'date' },
    { key: 'debit', label: 'Debit', kind: 'number' },
    { key: 'credit', label: 'Credit', kind: 'number' },
    { key: 'net', label: 'Net (debit less credit)', kind: 'number' },
  ],
  async load({ prisma }, tenantId, period) {
    const transactionDate = dateRange(period);
    const lines = await prisma.journalLine.findMany({
      where: {
        tenantId,
        journalEntry: {
          tenantId,
          status: { in: REPORTED_JOURNALS },
          archiveDeletedAt: null,
          ...(transactionDate ? { transactionDate } : {}),
        },
      },
      take: REPORT_ROW_CAP,
      orderBy: { journalEntry: { transactionDate: 'desc' } },
      select: {
        description: true,
        baseDebit: true,
        baseCredit: true,
        costCentre: { select: { name: true } },
        glAccount: {
          select: {
            code: true,
            name: true,
            category: true,
            classification: { select: { name: true } },
            accountGroup: { select: { name: true } },
          },
        },
        journalEntry: {
          select: {
            journalNumber: true,
            entryType: true,
            status: true,
            transactionDate: true,
            description: true,
            sourceModule: true,
            fiscalPeriod: { select: { name: true } },
          },
        },
      },
    });

    return lines.map((line): ReportRow => {
      const debit = money(line.baseDebit) ?? 0;
      const credit = money(line.baseCredit) ?? 0;
      const { glAccount: account, journalEntry: journal } = line;
      return {
        account: `${account.code} ${account.name}`,
        category: humanizeEnum(account.category),
        classification: label(account.classification?.name),
        group: label(account.accountGroup?.name),
        costCentre: label(line.costCentre?.name),
        period: journal.fiscalPeriod.name,
        journalType: humanizeEnum(journal.entryType),
        source: label(journal.sourceModule, 'Manual'),
        status: humanizeEnum(journal.status),
        journalNumber: journal.journalNumber,
        description: line.description ?? journal.description,
        date: journal.transactionDate,
        debit,
        credit,
        net: debit - credit,
      };
    });
  },
};

/** Drafts are in, so open work shows; voided documents are counted nowhere. */
const receivablesDataset: AnalyticsDataset = {
  key: 'accounting.receivables',
  label: 'Receivables',
  description:
    'Customer invoices and credit notes by customer, status and due date, in each document’s own currency.',
  requires: [P.RECEIVABLES_VIEW],
  dateField: 'documentDate',
  fields: [
    { key: 'customer', label: 'Customer', kind: 'category' },
    { key: 'type', label: 'Type', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'currency', label: 'Currency', kind: 'category' },
    { key: 'costCentre', label: 'Cost centre', kind: 'category' },
    { key: 'documentNumber', label: 'Document number', kind: 'text' },
    { key: 'documentDate', label: 'Document date', kind: 'date' },
    { key: 'dueDate', label: 'Due date', kind: 'date' },
    { key: 'subtotal', label: 'Subtotal', kind: 'number' },
    { key: 'tax', label: 'Tax', kind: 'number' },
    { key: 'total', label: 'Total', kind: 'number' },
  ],
  async load({ prisma }, tenantId, period) {
    const documentDate = dateRange(period);
    const documents = await prisma.accountingReceivableDocument.findMany({
      where: {
        tenantId,
        archiveDeletedAt: null,
        status: { not: AccountingReceivableStatus.VOIDED },
        ...(documentDate ? { documentDate } : {}),
      },
      take: REPORT_ROW_CAP,
      orderBy: { documentDate: 'desc' },
      select: {
        documentNumber: true,
        documentType: true,
        documentDate: true,
        dueDate: true,
        currency: true,
        status: true,
        subtotalAmount: true,
        taxAmount: true,
        totalAmount: true,
        customer: { select: { name: true } },
        costCentre: { select: { name: true } },
      },
    });
    return documents.map(
      (d): ReportRow => ({
        customer: d.customer.name,
        type: humanizeEnum(d.documentType),
        status: humanizeEnum(d.status),
        currency: d.currency,
        costCentre: label(d.costCentre?.name),
        documentNumber: d.documentNumber,
        documentDate: d.documentDate,
        dueDate: d.dueDate,
        subtotal: money(d.subtotalAmount),
        tax: money(d.taxAmount),
        total: money(d.totalAmount),
      }),
    );
  },
};

const payablesDataset: AnalyticsDataset = {
  key: 'accounting.payables',
  label: 'Payables',
  description:
    'Vendor bills and credit notes by vendor, status and due date, in each document’s own currency.',
  requires: [P.PAYABLES_VIEW],
  dateField: 'documentDate',
  fields: [
    { key: 'vendor', label: 'Vendor', kind: 'category' },
    { key: 'type', label: 'Type', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'currency', label: 'Currency', kind: 'category' },
    { key: 'costCentre', label: 'Cost centre', kind: 'category' },
    { key: 'documentNumber', label: 'Document number', kind: 'text' },
    { key: 'documentDate', label: 'Document date', kind: 'date' },
    { key: 'dueDate', label: 'Due date', kind: 'date' },
    { key: 'subtotal', label: 'Subtotal', kind: 'number' },
    { key: 'tax', label: 'Tax', kind: 'number' },
    { key: 'total', label: 'Total', kind: 'number' },
  ],
  async load({ prisma }, tenantId, period) {
    const documentDate = dateRange(period);
    const documents = await prisma.accountingPayableDocument.findMany({
      where: {
        tenantId,
        archiveDeletedAt: null,
        status: { not: AccountingPayableStatus.VOIDED },
        ...(documentDate ? { documentDate } : {}),
      },
      take: REPORT_ROW_CAP,
      orderBy: { documentDate: 'desc' },
      select: {
        documentNumber: true,
        documentType: true,
        documentDate: true,
        dueDate: true,
        currency: true,
        status: true,
        subtotalAmount: true,
        taxAmount: true,
        totalAmount: true,
        vendor: { select: { name: true } },
        costCentre: { select: { name: true } },
      },
    });
    return documents.map(
      (d): ReportRow => ({
        vendor: d.vendor.name,
        type: humanizeEnum(d.documentType),
        status: humanizeEnum(d.status),
        currency: d.currency,
        costCentre: label(d.costCentre?.name),
        documentNumber: d.documentNumber,
        documentDate: d.documentDate,
        dueDate: d.dueDate,
        subtotal: money(d.subtotalAmount),
        tax: money(d.taxAmount),
        total: money(d.totalAmount),
      }),
    );
  },
};

const cashbookDataset: AnalyticsDataset = {
  key: 'accounting.cashbook',
  label: 'Cashbook',
  description:
    'Receipts, payments and transfers by cash account, type and settlement method, in each entry’s own currency.',
  requires: [P.CASHBOOK_VIEW],
  dateField: 'transactionDate',
  fields: [
    { key: 'cashAccount', label: 'Cash account', kind: 'category' },
    { key: 'type', label: 'Type', kind: 'category' },
    { key: 'direction', label: 'Direction', kind: 'category' },
    { key: 'status', label: 'Status', kind: 'category' },
    { key: 'settlement', label: 'Settlement method', kind: 'category' },
    { key: 'currency', label: 'Currency', kind: 'category' },
    { key: 'source', label: 'Source', kind: 'category' },
    { key: 'description', label: 'Description', kind: 'text' },
    { key: 'transactionDate', label: 'Date', kind: 'date' },
    { key: 'amount', label: 'Amount', kind: 'number' },
    { key: 'charge', label: 'Charge', kind: 'number' },
  ],
  async load({ prisma }, tenantId, period) {
    const transactionDate = dateRange(period);
    const entries = await prisma.cashbookTransaction.findMany({
      where: {
        tenantId,
        archiveDeletedAt: null,
        status: { not: 'VOIDED' },
        ...(transactionDate ? { transactionDate } : {}),
      },
      take: REPORT_ROW_CAP,
      orderBy: { transactionDate: 'desc' },
      select: {
        transactionType: true,
        direction: true,
        status: true,
        settlementMethod: true,
        currency: true,
        sourceModule: true,
        description: true,
        transactionDate: true,
        amount: true,
        chargeAmount: true,
        cashAccount: { select: { name: true } },
      },
    });
    return entries.map(
      (e): ReportRow => ({
        cashAccount: e.cashAccount.name,
        type: humanizeEnum(e.transactionType),
        direction: humanizeEnum(e.direction),
        status: humanizeEnum(e.status),
        settlement: humanizeEnum(e.settlementMethod),
        currency: e.currency,
        source: label(e.sourceModule, 'Manual'),
        description: e.description,
        transactionDate: e.transactionDate,
        amount: money(e.amount),
        charge: money(e.chargeAmount),
      }),
    );
  },
};

export const ANALYTICS_DATASETS: AnalyticsDataset[] = [
  ledgerDataset,
  receivablesDataset,
  payablesDataset,
  cashbookDataset,
];
