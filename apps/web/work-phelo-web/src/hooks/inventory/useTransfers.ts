import type { ApprovalProof } from '@/hooks/inventory/useApprovalVerification';
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryApi, inventoryKeys, toNumber } from '@/hooks/inventory/inventoryApi';

export type TransferStatus =
  /** Placed, waiting for someone to approve it; approving sends the stock. */
  | 'PENDING_APPROVAL'
  /** Approved, nothing sent yet. */
  | 'APPROVED'
  /** Sent from the source, nothing received yet. */
  | 'IN_TRANSIT'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CLOSED'
  | 'CANCELLED'
  | 'REJECTED';

export interface TransferLine {
  id: string;
  itemId: string;
  variant: string | null;
  requestedQuantity: number;
  /** Units that have left the source. */
  dispatchedQuantity: number;
  /** Of those, the units that arrived in good order, arrived damaged, or never arrived. */
  receivedQuantity: number;
  damagedQuantity: number;
  missingQuantity: number;
}

export interface Transfer {
  id: string;
  reference: string;
  /** YYYY-MM-DD */
  date: string;
  sourceId: string;
  sourceName: string;
  destinationId: string;
  destinationName: string;
  notes: string | null;
  status: TransferStatus;
  createdBy: string;
  createdAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  lines: TransferLine[];
}

export const TRANSFER_STATUS_BADGE: Record<
  TransferStatus,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'info' | 'danger' }
> = {
  PENDING_APPROVAL: { label: 'Pending Approval', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'info' },
  IN_TRANSIT: { label: 'In Transit', variant: 'info' },
  PARTIALLY_RECEIVED: { label: 'Partially Received', variant: 'warning' },
  RECEIVED: { label: 'Received', variant: 'success' },
  CLOSED: { label: 'Closed', variant: 'success' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
};

/** What a line has had accounted for at the destination: arrived, damaged or missing. */
export const lineSettled = (l: TransferLine) =>
  l.receivedQuantity + l.damagedQuantity + l.missingQuantity;
/** Sent but not yet accounted for: the stock still on its way. */
export const linePending = (l: TransferLine) => Math.max(0, l.dispatchedQuantity - lineSettled(l));

export const transferPending = (t: Transfer) => t.lines.reduce((s, l) => s + linePending(l), 0);
export const transferRequested = (t: Transfer) =>
  t.lines.reduce((s, l) => s + l.requestedQuantity, 0);

export const canEditTransfer = (t: Transfer) => t.status === 'PENDING_APPROVAL';
export const canApproveTransfer = (t: Transfer) => t.status === 'PENDING_APPROVAL';
export const canReceiveTransfer = (t: Transfer) =>
  ['IN_TRANSIT', 'PARTIALLY_RECEIVED'].includes(t.status) && transferPending(t) > 0;
export const canCancelTransfer = (t: Transfer) => t.status === 'PENDING_APPROVAL';
/** An approved transfer with nothing received yet can still be pulled back to the source. */
export const canCancelInTransit = (t: Transfer) =>
  t.status === 'IN_TRANSIT' && t.lines.every((l) => lineSettled(l) === 0);
export const canCloseTransfer = (t: Transfer) =>
  t.status === 'PARTIALLY_RECEIVED' && transferPending(t) === 0;

interface ApiTransferLine {
  id: string;
  itemId: string;
  variantName: string | null;
  requestedQuantity: string;
  dispatchedQuantity: string;
  receivedQuantity: string;
  damagedQuantity: string;
  missingQuantity: string;
}

interface ApiTransfer {
  id: string;
  reference: string;
  transferDate: string;
  sourceLocationId: string;
  destinationLocationId: string;
  source: { name: string };
  destination: { name: string };
  notes: string | null;
  status: TransferStatus;
  createdBy: string;
  createdAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  lines: ApiTransferLine[];
}

function fromApi(t: ApiTransfer): Transfer {
  return {
    id: t.id,
    reference: t.reference,
    date: t.transferDate.slice(0, 10),
    sourceId: t.sourceLocationId,
    sourceName: t.source.name,
    destinationId: t.destinationLocationId,
    destinationName: t.destination.name,
    notes: t.notes,
    status: t.status,
    createdBy: t.createdBy,
    createdAt: t.createdAt,
    approvedBy: t.approvedBy,
    approvedAt: t.approvedAt,
    rejectedBy: t.rejectedBy,
    rejectedAt: t.rejectedAt,
    rejectionReason: t.rejectionReason,
    lines: t.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      variant: l.variantName,
      requestedQuantity: toNumber(l.requestedQuantity) ?? 0,
      dispatchedQuantity: toNumber(l.dispatchedQuantity) ?? 0,
      receivedQuantity: toNumber(l.receivedQuantity) ?? 0,
      damagedQuantity: toNumber(l.damagedQuantity) ?? 0,
      missingQuantity: toNumber(l.missingQuantity) ?? 0,
    })),
  };
}

export interface NewTransfer {
  reference: string | null;
  date: string;
  sourceId: string;
  destinationId: string;
  notes: string | null;
  lines: { itemId: string; variant: string | null; quantity: number }[];
}

export interface TransferReceipt {
  date: string;
  notes: string | null;
  lines: {
    lineId: string;
    receivedQuantity: number;
    damagedQuantity: number;
    missingQuantity: number;
  }[];
}

/** Transfer orders from the inventory service, and the actions that take one through its steps. */
export function useTransfers() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: inventoryKeys.transfers,
    queryFn: () => inventoryApi.get<ApiTransfer[]>('/transfers'),
  });
  const transfers = useMemo(() => (data ?? []).map(fromApi), [data]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: inventoryKeys.transfers });
  // Approving (which sends the stock) and receiving move stock, so stock figures, batches and movements change too.
  const refreshStock = () => {
    refresh();
    for (const key of [
      inventoryKeys.movements,
      inventoryKeys.balances,
      inventoryKeys.variantBalances,
      inventoryKeys.lots,
    ])
      queryClient.invalidateQueries({ queryKey: key });
  };

  const create = useMutation({
    mutationFn: (t: NewTransfer) =>
      inventoryApi.post<ApiTransfer>('/transfers', {
        reference: t.reference,
        transferDate: t.date,
        sourceLocationId: t.sourceId,
        destinationLocationId: t.destinationId,
        notes: t.notes,
        lines: t.lines.map((l) => ({
          itemId: l.itemId,
          variant: l.variant,
          quantity: String(l.quantity),
        })),
      }),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, transfer: t }: { id: string; transfer: NewTransfer }) =>
      inventoryApi.patch<ApiTransfer>(`/transfers/${id}`, {
        reference: t.reference,
        transferDate: t.date,
        sourceLocationId: t.sourceId,
        destinationLocationId: t.destinationId,
        notes: t.notes,
        lines: t.lines.map((l) => ({
          itemId: l.itemId,
          variant: l.variant,
          quantity: String(l.quantity),
        })),
      }),
    onSuccess: refresh,
  });
  const approve = useMutation({
    mutationFn: ({ id, proof }: { id: string; proof: ApprovalProof }) =>
      inventoryApi.post<ApiTransfer>(`/transfers/${id}/approve`, proof),
    onSettled: refreshStock,
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      inventoryApi.post<ApiTransfer>(`/transfers/${id}/reject`, { reason }),
    onSettled: refresh,
  });
  const receive = useMutation({
    mutationFn: ({ id, receipt }: { id: string; receipt: TransferReceipt }) =>
      inventoryApi.post<ApiTransfer>(`/transfers/${id}/receive`, {
        receiveDate: receipt.date,
        notes: receipt.notes,
        lines: receipt.lines.map((l) => ({
          lineId: l.lineId,
          receivedQuantity: String(l.receivedQuantity),
          damagedQuantity: String(l.damagedQuantity),
          missingQuantity: String(l.missingQuantity),
        })),
      }),
    onSettled: refreshStock,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => inventoryApi.post<ApiTransfer>(`/transfers/${id}/cancel`, {}),
    onSettled: refresh,
  });
  const cancelInTransit = useMutation({
    mutationFn: (id: string) =>
      inventoryApi.post<ApiTransfer>(`/transfers/${id}/cancel-in-transit`, {}),
    onSettled: refreshStock,
  });
  const close = useMutation({
    mutationFn: (id: string) => inventoryApi.post<ApiTransfer>(`/transfers/${id}/close`, {}),
    onSettled: refresh,
  });

  return {
    transfers,
    isLoading,
    createTransfer: create.mutateAsync,
    isCreating: create.isPending,
    updateTransfer: (id: string, transfer: NewTransfer) => update.mutateAsync({ id, transfer }),
    isUpdating: update.isPending,
    approveTransfer: (id: string, proof: ApprovalProof) => approve.mutateAsync({ id, proof }),
    isApproving: approve.isPending,
    rejectTransfer: (id: string, reason: string) => reject.mutateAsync({ id, reason }),
    isRejecting: reject.isPending,
    receiveTransfer: (id: string, receipt: TransferReceipt) => receive.mutateAsync({ id, receipt }),
    isReceiving: receive.isPending,
    cancelTransfer: cancel.mutateAsync,
    isCancelling: cancel.isPending,
    cancelInTransit: cancelInTransit.mutateAsync,
    isCancellingInTransit: cancelInTransit.isPending,
    closeTransfer: close.mutateAsync,
    isClosing: close.isPending,
  };
}
