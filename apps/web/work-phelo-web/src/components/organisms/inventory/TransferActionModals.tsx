'use client';

import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { RejectModal } from '@/components/organisms/inventory/RejectModal';
import { linePending, useTransfers, type Transfer } from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

interface TransferModalProps {
  /** The transfer to act on; null while closed. */
  transfer: Transfer | null;
  onClose: () => void;
}

/** Rejects a transfer waiting for approval, keeping the reason with it. */
export function RejectTransferModal({ transfer, onClose }: TransferModalProps) {
  const toast = useToast();
  const { rejectTransfer, isRejecting } = useTransfers();
  const confirm = async (reason: string) => {
    if (!transfer) return;
    try {
      await rejectTransfer(transfer.id, reason);
      toast.success('Transfer rejected');
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not reject the transfer'));
    }
  };
  return (
    <RejectModal
      isOpen={transfer !== null}
      title="Reject Transfer"
      description={`Reject ${transfer?.reference ?? 'this transfer'}? No stock will be moved.`}
      isLoading={isRejecting}
      onClose={onClose}
      onConfirm={confirm}
    />
  );
}

/**
 * Confirms, then cancels, a transfer: one still waiting for approval, or an approved one with
 * nothing received yet, whose stock in transit goes back to the source.
 */
export function CancelTransferModal({ transfer, onClose }: TransferModalProps) {
  const toast = useToast();
  const { cancelTransfer, isCancelling, cancelInTransit, isCancellingInTransit } = useTransfers();
  const inTransit = !!transfer && transfer.status !== 'PENDING_APPROVAL';
  const returning = (transfer?.lines ?? []).reduce((n, l) => n + linePending(l), 0);
  const confirm = async () => {
    if (!transfer) return;
    try {
      if (inTransit) await cancelInTransit(transfer.id);
      else await cancelTransfer(transfer.id);
      toast.success(
        inTransit
          ? 'Transfer cancelled and the stock returned to the source'
          : 'Transfer cancelled',
      );
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not cancel the transfer'));
    }
  };
  return (
    <Modal
      isOpen={transfer !== null}
      onClose={onClose}
      title="Cancel Transfer"
      description={
        inTransit
          ? `Cancel ${transfer?.reference}? The ${returning.toLocaleString(undefined, { maximumFractionDigits: 4 })} units in transit go back to ${transfer?.sourceName}, into the batches they came from. This cannot be undone.`
          : `Cancel ${transfer?.reference ?? 'this transfer'}? No stock has moved yet, so stock is not affected. This cannot be undone.`
      }
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Keep Transfer
          </Button>
          <Button
            variant="danger"
            isLoading={isCancelling || isCancellingInTransit}
            loadingText="Cancelling..."
            onClick={confirm}
          >
            Cancel Transfer
          </Button>
        </div>
      }
    />
  );
}

/** Confirms, then closes, a part-received transfer: what was not received is no longer expected. */
export function CloseTransferModal({ transfer, onClose }: TransferModalProps) {
  const toast = useToast();
  const { closeTransfer, isClosing } = useTransfers();
  const confirm = async () => {
    if (!transfer) return;
    try {
      await closeTransfer(transfer.id);
      toast.success('Transfer closed');
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not close the transfer'));
    }
  };
  return (
    <Modal
      isOpen={transfer !== null}
      onClose={onClose}
      title="Close Transfer"
      description={`Close ${transfer?.reference ?? 'this transfer'}? Anything not yet received is no longer expected. Stock already moved stays where it is. This cannot be undone.`}
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Keep Open
          </Button>
          <Button isLoading={isClosing} loadingText="Closing..." onClick={confirm}>
            Close Transfer
          </Button>
        </div>
      }
    />
  );
}
