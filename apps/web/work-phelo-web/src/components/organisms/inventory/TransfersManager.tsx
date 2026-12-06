'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  CancelTransferModal,
  CloseTransferModal,
  RejectTransferModal,
} from '@/components/organisms/inventory/TransferActionModals';
import { ApproveTransferModal } from '@/components/organisms/inventory/ApproveTransferModal';
import { ReceiveTransferPanel } from '@/components/organisms/inventory/ReceiveTransferPanel';
import { TransferOrderPanel } from '@/components/organisms/inventory/TransferOrderPanel';
import { TransfersTable } from '@/components/organisms/inventory/TransfersTable';
import { useCanApprove } from '@/hooks/inventory/useApprovalAccess';
import { type Transfer } from '@/hooks/inventory/useTransfers';

interface TransfersManagerProps {
  transfers: Transfer[];
  isLoading?: boolean;
  actionButton?: { label: string; onClick: () => void };
}

/**
 * A transfers table with its Receive form and its Reject, Close and Cancel
 * confirmations. Selecting a row opens that transfer's details page.
 */
export function TransfersManager({ transfers, isLoading, actionButton }: TransfersManagerProps) {
  const router = useRouter();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const canApprove = useCanApprove('TRANSFER');
  const [approveTarget, setApproveTarget] = useState<Transfer | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [receiveId, setReceiveId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Transfer | null>(null);
  const [closeTarget, setCloseTarget] = useState<Transfer | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Transfer | null>(null);
  const receiveTarget = transfers.find((t) => t.id === receiveId) ?? null;

  return (
    <>
      <TransfersTable
        transfers={transfers}
        isLoading={isLoading}
        actionButton={actionButton}
        onApprove={canApprove ? setApproveTarget : undefined}
        onReject={canApprove ? setRejectTarget : undefined}
        onReceive={canApprove ? (t) => setReceiveId(t.id) : undefined}
        onCloseTransfer={canApprove ? setCloseTarget : undefined}
        onCancel={setCancelTarget}
        onCancelInTransit={canApprove ? setCancelTarget : undefined}
        onEdit={(t) => setEditId(t.id)}
        onRowClick={(t) => router.push(`/${tenantSlug}/operations/inventory/transfers/${t.id}`)}
      />
      <TransferOrderPanel
        key={`edit-${editId ?? 'none'}`}
        isOpen={editId !== null}
        transfer={transfers.find((t) => t.id === editId) ?? null}
        onClose={() => setEditId(null)}
      />
      <ApproveTransferModal transfer={approveTarget} onClose={() => setApproveTarget(null)} />
      <ReceiveTransferPanel
        key={`receive-${receiveTarget?.id ?? 'none'}`}
        transfer={receiveTarget}
        onClose={() => setReceiveId(null)}
      />
      <CloseTransferModal transfer={closeTarget} onClose={() => setCloseTarget(null)} />
      <RejectTransferModal transfer={rejectTarget} onClose={() => setRejectTarget(null)} />
      <CancelTransferModal transfer={cancelTarget} onClose={() => setCancelTarget(null)} />
    </>
  );
}
