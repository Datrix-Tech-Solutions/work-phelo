'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  CancelTransferModal,
  CloseTransferModal,
  RejectTransferModal,
} from '@/components/organisms/inventory/TransferActionModals';
import { ReceiveTransferPanel } from '@/components/organisms/inventory/ReceiveTransferPanel';
import { TransfersTable } from '@/components/organisms/inventory/TransfersTable';
import { useCanApprove } from '@/hooks/inventory/useApprovalAccess';
import { useTransfers, type Transfer } from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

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
  const toast = useToast();
  const canApprove = useCanApprove('TRANSFER');
  const { approveTransfer } = useTransfers();
  const [receiveId, setReceiveId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Transfer | null>(null);
  const [closeTarget, setCloseTarget] = useState<Transfer | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Transfer | null>(null);
  const receiveTarget = transfers.find((t) => t.id === receiveId) ?? null;

  const approve = async (transfer: Transfer) => {
    try {
      await approveTransfer(transfer.id);
      toast.success('Transfer approved');
    } catch (err) {
      toast.error(extractError(err, 'Could not approve the transfer'));
    }
  };

  return (
    <>
      <TransfersTable
        transfers={transfers}
        isLoading={isLoading}
        actionButton={actionButton}
        onApprove={canApprove ? approve : undefined}
        onReject={canApprove ? setRejectTarget : undefined}
        onReceive={canApprove ? (t) => setReceiveId(t.id) : undefined}
        onCloseTransfer={canApprove ? setCloseTarget : undefined}
        onCancel={setCancelTarget}
        onRowClick={(t) => router.push(`/${tenantSlug}/operations/inventory/transfers/${t.id}`)}
      />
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
