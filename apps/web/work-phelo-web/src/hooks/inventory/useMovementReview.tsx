'use client';

import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { PERMISSION_AREA, useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { useState } from 'react';
import { RejectModal } from '@/components/organisms/inventory/RejectModal';
import { useMovementApproval, type StockMovement } from '@/hooks/inventory/useStockMovements';
import { extractError } from '@/lib/extractError';
import { useToast } from '@/hooks/useToast';

/** A movement waiting for approval can be approved or rejected. */
export const isAwaitingApproval = (m: StockMovement) => m.status === 'PENDING';

/**
 * Approve and reject for movements waiting for approval, shared by the table and details page.
 * Render `modals` once alongside whatever triggers these.
 */
export function useMovementReview({ onDone }: { onDone?: () => void } = {}) {
  const toast = useToast();
  const { canAt } = useWarehouseAccess();
  const { approveMovement, rejectMovement, isApproving, isRejecting } = useMovementApproval();
  const { verifyThen, verificationModal } = useApprovalVerification();
  const [rejectTarget, setRejectTarget] = useState<StockMovement | null>(null);

  // Whoever may approve may reject. The warehouse stock leaves from decides, when there is one.
  const canReview = (m: StockMovement) =>
    isAwaitingApproval(m) &&
    canAt(`${PERMISSION_AREA[m.type]}:EDIT`, m.fromWarehouseId ?? m.toWarehouseId);
  // A transfer saved the old way can only be rejected; stock now moves by transfer order.
  const canApprove = (m: StockMovement) => canReview(m) && m.type !== 'TRANSFER';

  const approve = (m: StockMovement) =>
    verifyThen({
      path: `/stock-movement-requests/${m.id}`,
      subject: m.reference,
      approve: async (proof) => {
        await approveMovement(m.id, proof);
        toast.success('Approved. Stock has been updated.');
        onDone?.();
      },
      onFailed: (err) => toast.error(extractError(err, 'Could not approve it')),
    });

  const confirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    try {
      await rejectMovement(rejectTarget.id, reason);
      toast.success('Rejected');
      setRejectTarget(null);
    } catch (err) {
      toast.error(extractError(err, 'Could not reject it'));
    }
  };

  const modals = (
    <>
      <RejectModal
        isOpen={rejectTarget !== null}
        title="Reject Movement"
        description={`Reject ${rejectTarget?.reference ?? 'this movement'}? Stock is not changed.`}
        isLoading={isRejecting}
        onClose={() => setRejectTarget(null)}
        onConfirm={confirmReject}
      />
      {verificationModal}
    </>
  );

  return { canReview, canApprove, approve, isApproving, requestReject: setRejectTarget, modals };
}
