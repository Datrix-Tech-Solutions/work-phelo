'use client';

import { DataTable, type Column } from '@/components/organisms/shared/DataTable';
import { TableButton } from '@/components/atoms/TableButton';
import { formatSourceEventDescription } from '@/config/reinsurance-event-catalog';
import { formatDate } from '@/lib/accounting/profitAndLoss';
import { formatJournalNumber } from '@/lib/formatters';
import type { AccountActivityLine, AccountActivityReport } from '@/types/accounting';

export const activityAmount = (value: string) =>
  Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const amountColumn = (
  key: 'debit' | 'credit' | 'runningBalance',
  label: string,
): Column<AccountActivityLine> => ({
  key,
  label,
  width: '120px',
  className: 'text-right',
  render: (row) => (
    <span className="block text-right">
      {key !== 'runningBalance' && !Number(row[key]) ? '—' : activityAmount(row[key])}
    </span>
  ),
});

/** One page of activity lines, each carrying its own account's running balance. */
export function AccountActivityLines({
  report,
  isLoading,
  showAccount,
  onPageChange,
  onViewJournal,
}: {
  report: AccountActivityReport | undefined;
  isLoading: boolean;
  showAccount: boolean;
  onPageChange: (page: number) => void;
  /** Left out when the user may not open journals. */
  onViewJournal?: (journalId: string) => void;
}) {
  const columns: Column<AccountActivityLine>[] = [
    {
      key: 'date',
      label: 'Date',
      width: '100px',
      render: (row) => formatDate(row.journalDate.slice(0, 10)),
    },
    {
      key: 'journal',
      label: 'Journal',
      width: '130px',
      render: (row) => formatJournalNumber(row.journalNumber),
    },
    { key: 'reference', label: 'Reference', width: '110px', render: (row) => row.reference ?? '—' },
    ...(showAccount
      ? [
          {
            key: 'account',
            label: 'Account',
            width: '170px',
            render: (row: AccountActivityLine) => (
              <span title={`${row.accountCode} — ${row.accountName}`}>
                {row.accountCode} — {row.accountName}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'description',
      label: 'Description',
      width: 'minmax(150px, 1fr)',
      render: (row) => (
        <span title={row.description ?? undefined}>
          {formatSourceEventDescription(row.description)}
        </span>
      ),
    },
    amountColumn('debit', 'Debit'),
    amountColumn('credit', 'Credit'),
    amountColumn('runningBalance', 'Balance'),
    ...(onViewJournal
      ? [
          {
            key: 'view',
            label: '',
            width: '70px',
            render: (row: AccountActivityLine) => (
              <TableButton variant="blue" onClick={() => onViewJournal(row.journalEntryId)}>
                View
              </TableButton>
            ),
          },
        ]
      : []),
  ];

  return (
    <DataTable
      columns={columns}
      data={report?.lines ?? []}
      isLoading={isLoading}
      emptyMessage="No posted activity in this period"
      currentPage={report?.page ?? 1}
      totalPages={report ? Math.max(1, Math.ceil(report.totalLines / report.pageSize)) : 1}
      onPageChange={onPageChange}
      noInternalScroll
    />
  );
}
