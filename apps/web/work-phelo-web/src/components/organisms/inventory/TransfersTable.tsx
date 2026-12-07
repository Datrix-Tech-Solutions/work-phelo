'use client';

import { useTransferRights } from '@/hooks/inventory/useWarehouseAccess';
import { useState } from 'react';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { Badge } from '@/components/atoms/Badge';
import { formatDate } from '@/lib/formatters';
import {
  TRANSFER_STATUS_BADGE,
  canApproveTransfer,
  canCancelInTransit,
  canCancelTransfer,
  canEditTransfer,
  canCloseTransfer,
  canReceiveTransfer,
  transferRequested,
  type Transfer,
} from '@/hooks/inventory/useTransfers';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';

const PAGE_SIZE = 10;
const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

interface TransfersTableProps {
  transfers: Transfer[];
  isLoading?: boolean;
  onApprove?: (transfer: Transfer) => void;
  onReject?: (transfer: Transfer) => void;
  onReceive?: (transfer: Transfer) => void;
  onCloseTransfer?: (transfer: Transfer) => void;
  onCancel?: (transfer: Transfer) => void;
  /** Cancels an approved transfer whose stock has not been received: the stock goes back. */
  onCancelInTransit?: (transfer: Transfer) => void;
  onEdit?: (transfer: Transfer) => void;
  onRowClick?: (transfer: Transfer) => void;
  /** The primary toolbar button, e.g. "New Transfer". */
  actionButton?: { label: string; onClick: () => void };
}

/** Searchable, paged table of transfer orders. */
export function TransfersTable({
  transfers,
  isLoading,
  actionButton,
  onApprove,
  onReject,
  onReceive,
  onCloseTransfer,
  onCancel,
  onCancelInTransit,
  onEdit,
  onRowClick,
}: TransfersTableProps) {
  const rights = useTransferRights();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [statusValue, setStatusValue] = useState('');
  const { items } = useInventoryItems();

  // "3 items" for a multi-line transfer; the item's own name for a single line.
  const itemsLabel = (t: Transfer) =>
    t.lines.length === 1
      ? (items.find((i) => i.id === t.lines[0].itemId)?.name ?? '1 item')
      : `${t.lines.length} items`;

  const term = search.trim().toLowerCase();
  const filtered = transfers.filter(
    (t) =>
      (!statusValue || t.status === statusValue) &&
      (!term ||
        t.reference.toLowerCase().includes(term) ||
        t.sourceName.toLowerCase().includes(term) ||
        t.destinationName.toLowerCase().includes(term) ||
        itemsLabel(t).toLowerCase().includes(term)),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: Column<Transfer>[] = [
    {
      key: 'reference',
      label: 'Reference',
      width: 'minmax(130px, 1fr)',
      render: (row) => <span className="font-mono font-medium text-gray-900">{row.reference}</span>,
    },
    {
      key: 'date',
      label: 'Date',
      width: '90px',
      render: (row) => (
        <span className="text-sm font-semibold text-gray-500">{formatDate(row.date)}</span>
      ),
    },
    {
      key: 'from',
      label: 'From',
      width: 'minmax(120px, 1fr)',
      render: (row) => (
        <span className="text-sm font-semibold text-gray-900">{row.sourceName}</span>
      ),
    },
    {
      key: 'to',
      label: 'To',
      width: 'minmax(120px, 1fr)',
      render: (row) => (
        <span className="text-sm font-semibold text-gray-900">{row.destinationName}</span>
      ),
    },
    {
      key: 'items',
      label: 'Items',
      width: 'minmax(90px, 1fr)',
      className: 'min-w-0 overflow-hidden pr-4',
      render: (row) => (
        <span
          className="block truncate text-sm font-semibold text-gray-900"
          title={itemsLabel(row)}
        >
          {itemsLabel(row)}
        </span>
      ),
    },
    {
      key: 'quantity',
      label: 'QTY',
      width: '70px',
      render: (row) => (
        <span className="text-sm font-semibold text-gray-500">
          {formatNumber(transferRequested(row))}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: '150px',
      render: (row) => {
        const { label, variant } = TRANSFER_STATUS_BADGE[row.status];
        return <Badge variant={variant} label={label} />;
      },
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={rows}
      onRowClick={onRowClick}
      isLoading={isLoading}
      emptyMessage="No transfers found"
      searchPlaceholder="Search by reference, warehouse or item..."
      searchValue={search}
      onSearch={(q) => {
        setSearch(q);
        setPage(1);
      }}
      extraFilters={
        <div className="w-48">
          <SearchSelect
            placeholder="Status"
            allLabel="All Statuses"
            showAllOption
            clearable={false}
            options={Object.entries(TRANSFER_STATUS_BADGE).map(([value, { label }]) => ({
              value,
              label,
            }))}
            value={statusValue}
            onChange={(v) => {
              setStatusValue(v);
              setPage(1);
            }}
          />
        </div>
      }
      rowActions={(row) => [
        ...(canEditTransfer(row) && rights(row).send && onEdit
          ? [{ label: 'Edit Transfer', onClick: () => onEdit(row) }]
          : []),
        ...(canApproveTransfer(row) && rights(row).approve && onApprove
          ? [{ label: 'Approve', onClick: () => onApprove(row) }]
          : []),
        ...(canApproveTransfer(row) && rights(row).approve && onReject
          ? [{ label: 'Reject', danger: true, onClick: () => onReject(row) }]
          : []),
        ...(canReceiveTransfer(row) && rights(row).receive && onReceive
          ? [{ label: 'Receive Items', onClick: () => onReceive(row) }]
          : []),
        ...(canCloseTransfer(row) && rights(row).receive && onCloseTransfer
          ? [{ label: 'Close Transfer', onClick: () => onCloseTransfer(row) }]
          : []),
        ...(canCancelInTransit(row) && rights(row).approve && onCancelInTransit
          ? [{ label: 'Cancel Transfer', danger: true, onClick: () => onCancelInTransit(row) }]
          : []),
        ...(canCancelTransfer(row) && rights(row).send && onCancel
          ? [{ label: 'Cancel Transfer', danger: true, onClick: () => onCancel(row) }]
          : []),
      ]}
      actionButton={actionButton}
      singleActionAsButton={false}
      currentPage={page}
      totalPages={totalPages}
      onPageChange={setPage}
      noInternalScroll
    />
  );
}
