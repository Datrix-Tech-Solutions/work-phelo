'use client';

import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { RejectModal } from '@/components/organisms/inventory/RejectModal';
import { useTransfers, type Transfer } from '@/hooks/inventory/useTransfers';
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

/** Confirms, then cancels, a transfer nothing has been dispatched on. */
export function CancelTransferModal({ transfer, onClose }: TransferModalProps) {
  const toast = useToast();
  const { cancelTransfer, isCancelling } = useTransfers();
  const confirm = async () => {
    if (!transfer) return;
    try {
      await cancelTransfer(transfer.id);
      toast.success('Transfer cancelled');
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
      description={`Cancel ${transfer?.reference ?? 'this transfer'}? Nothing has been dispatched, so stock is not affected. This cannot be undone.`}
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Keep Transfer
          </Button>
          <Button
            variant="danger"
            isLoading={isCancelling}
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

/** Confirms, then closes, a part-received transfer: what was not dispatched is no longer expected. */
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
      description={`Close ${transfer?.reference ?? 'this transfer'}? Whatever has not been dispatched is no longer expected. Stock already moved stays where it is. This cannot be undone.`}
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
