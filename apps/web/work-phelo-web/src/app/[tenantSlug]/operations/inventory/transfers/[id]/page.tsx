'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { InventoryBreadcrumb } from '@/components/molecules/inventory/InventoryBreadcrumb';
import { Badge } from '@/components/atoms/Badge';
import { Button } from '@/components/atoms/Button';
import { CollapsibleOverview } from '@/components/atoms/CollapsibleOverview';
import { DetailField } from '@/components/atoms/DetailField';
import { DataTable, type Column } from '@/components/organisms/shared/DataTable';
import { DispatchTransferPanel } from '@/components/organisms/inventory/DispatchTransferPanel';
import { ReceiveTransferPanel } from '@/components/organisms/inventory/ReceiveTransferPanel';
import { TransferTimeline } from '@/components/organisms/inventory/TransferTimeline';
import {
  CancelTransferModal,
  CloseTransferModal,
  RejectTransferModal,
} from '@/components/organisms/inventory/TransferActionModals';
import { useCanApprove } from '@/hooks/inventory/useApprovalAccess';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import { useUserNames } from '@/hooks/inventory/useUserNames';
import {
  TRANSFER_STATUS_BADGE,
  canApproveTransfer,
  canCancelTransfer,
  canCloseTransfer,
  canDispatchTransfer,
  canReceiveTransfer,
  linePending,
  useTransfers,
  type TransferLine,
} from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { formatDate } from '@/lib/formatters';
import { pageContent, pageHeader } from '@/lib/layout';

const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

export default function TransferDetailsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = use(params);
  const base = `/${tenantSlug}/operations/inventory`;
  const { transfers, isLoading, approveTransfer, isApproving } = useTransfers();
  const { items } = useInventoryItems();
  const unitSymbol = useUnitSymbol();
  const toast = useToast();
  const userName = useUserNames();
  const canApprove = useCanApprove('TRANSFER');
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

  const transfer = transfers.find((t) => t.id === id);

  const approve = async () => {
    if (!transfer) return;
    try {
      await approveTransfer(transfer.id);
      toast.success('Transfer approved');
    } catch (err) {
      toast.error(extractError(err, 'Could not approve the transfer'));
    }
  };

  if (!isLoading && !transfer) {
    return (
      <div className={`${pageHeader} flex flex-col gap-3 text-sm text-gray-500`}>
        <span>Transfer not found.</span>
        <Link href={`${base}/transfers`} className="w-fit text-brand hover:underline">
          Back to transfers
        </Link>
      </div>
    );
  }
  if (!transfer) {
    return (
      <div className={`${pageHeader} flex flex-col gap-6`}>
        <div className="h-5 w-64 animate-pulse rounded bg-gray-100" />
        <div className="h-24 animate-pulse rounded bg-gray-100" />
      </div>
    );
  }

  const { label, variant } = TRANSFER_STATUS_BADGE[transfer.status];
  const itemOf = (itemId: string) => items.find((i) => i.id === itemId);
  const quantity = (n: number, itemId: string) => (
    <span className="text-sm font-semibold text-gray-500">
      {formatNumber(n)} {unitSymbol(itemOf(itemId)?.unitId)}
    </span>
  );
  const lineColumns: Column<TransferLine>[] = [
    {
      key: 'item',
      label: 'Item',
      width: 'minmax(180px, 2fr)',
      render: (l) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-bold text-gray-900">
            {itemOf(l.itemId)?.name ?? 'Item'}
          </span>
          {l.variant && <span className="truncate text-xs text-gray-500">{l.variant}</span>}
        </div>
      ),
    },
    {
      key: 'requested',
      label: 'Requested',
      width: '100px',
      render: (l) => quantity(l.requestedQuantity, l.itemId),
    },
    {
      key: 'dispatched',
      label: 'Dispatched',
      width: '100px',
      render: (l) => quantity(l.dispatchedQuantity, l.itemId),
    },
    {
      key: 'inTransit',
      label: 'In Transit',
      width: '100px',
      render: (l) => quantity(linePending(l), l.itemId),
    },
    {
      key: 'received',
      label: 'Received',
      width: '100px',
      render: (l) => quantity(l.receivedQuantity, l.itemId),
    },
    {
      key: 'damaged',
      label: 'Damaged',
      width: '100px',
      render: (l) => quantity(l.damagedQuantity, l.itemId),
    },
    {
      key: 'missing',
      label: 'Missing',
      width: '100px',
      render: (l) => quantity(l.missingQuantity, l.itemId),
    },
  ];

  return (
    <>
      <div className={`${pageHeader} flex shrink-0 flex-col gap-3`}>
        <InventoryBreadcrumb
          root={{ label: 'Transfers', href: `${base}/transfers` }}
          current={transfer.reference}
          currentClassName="text-gray-700 font-medium font-mono"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="font-mono text-xl font-semibold text-gray-900">{transfer.reference}</h1>
            <Badge variant={variant} label={label} />
          </div>
          <div className="flex items-center gap-3">
            {canApprove && canApproveTransfer(transfer) && (
              <>
                <Button
                  size="xs"
                  onClick={approve}
                  isLoading={isApproving}
                  loadingText="Approving..."
                >
                  Approve
                </Button>
                <Button size="xs" variant="outline" onClick={() => setRejectOpen(true)}>
                  Reject
                </Button>
              </>
            )}
            {canApprove && canDispatchTransfer(transfer) && (
              <Button size="xs" variant="outline" onClick={() => setDispatchOpen(true)}>
                Dispatch Items
              </Button>
            )}
            {canApprove && canReceiveTransfer(transfer) && (
              <Button size="xs" variant="outline" onClick={() => setReceiveOpen(true)}>
                Receive Items
              </Button>
            )}
            {canApprove && canCloseTransfer(transfer) && (
              <Button size="xs" variant="outline" onClick={() => setCloseOpen(true)}>
                Close Transfer
              </Button>
            )}
            {canCancelTransfer(transfer) && (
              <Button size="xs" variant="danger" onClick={() => setCancelOpen(true)}>
                Cancel Transfer
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className={`${pageContent} flex flex-col gap-6`}>
        <CollapsibleOverview title="Overview">
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
            <DetailField label="From" value={transfer.sourceName} />
            <DetailField label="To" value={transfer.destinationName} />
            <DetailField label="Transfer Date" value={formatDate(transfer.date)} />
            <DetailField label="Created By" value={userName(transfer.createdBy)} />
            {transfer.status === 'REJECTED' ? (
              <>
                <DetailField label="Rejected By" value={userName(transfer.rejectedBy)} />
                <DetailField label="Reason" value={transfer.rejectionReason || '—'} />
              </>
            ) : (
              <DetailField
                label="Approved By"
                value={
                  transfer.status === 'PENDING_APPROVAL'
                    ? 'Awaiting approval'
                    : userName(transfer.approvedBy)
                }
              />
            )}
            <DetailField label="Notes" value={transfer.notes || '—'} />
          </div>
        </CollapsibleOverview>

        <TransferTimeline transfer={transfer} />

        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-gray-900">Items</span>
          <DataTable
            columns={lineColumns}
            data={transfer.lines}
            emptyMessage="No items on this transfer"
            currentPage={1}
            totalPages={0}
            onPageChange={() => {}}
            noInternalScroll
          />
        </div>
      </div>

      <DispatchTransferPanel
        key={`dispatch-${transfer.id}-${dispatchOpen}`}
        transfer={dispatchOpen ? transfer : null}
        onClose={() => setDispatchOpen(false)}
      />
      <ReceiveTransferPanel
        key={`receive-${transfer.id}-${receiveOpen}`}
        transfer={receiveOpen ? transfer : null}
        onClose={() => setReceiveOpen(false)}
      />
      <CloseTransferModal
        transfer={closeOpen ? transfer : null}
        onClose={() => setCloseOpen(false)}
      />
      <RejectTransferModal
        transfer={rejectOpen ? transfer : null}
        onClose={() => setRejectOpen(false)}
      />
      <CancelTransferModal
        transfer={cancelOpen ? transfer : null}
        onClose={() => setCancelOpen(false)}
      />
    </>
  );
}
