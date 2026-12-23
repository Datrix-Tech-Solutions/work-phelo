'use client';

import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import { useTransfers, type Transfer } from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { formatDate } from '@/lib/formatters';

interface ApproveTransferModalProps {
  /** The transfer waiting for approval; null while closed. */
  transfer: Transfer | null;
  onClose: () => void;
}

const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

/** A read-only summary of what approving will send, with the approval itself. */
export function ApproveTransferModal({ transfer, onClose }: ApproveTransferModalProps) {
  const toast = useToast();
  const { items } = useInventoryItems();
  const unitSymbol = useUnitSymbol();
  const { approveTransfer, isApproving } = useTransfers();

  const { verifyThen, isVerifying, verificationModal } = useApprovalVerification();
  const approve = () => {
    if (!transfer) return;
    verifyThen({
      path: `/transfers/${transfer.id}`,
      subject: transfer.reference,
      approve: async (proof) => {
        await approveTransfer(transfer.id, proof);
        toast.success('Transfer approved and the stock sent');
        onClose();
      },
      onFailed: (err) => toast.error(extractError(err, 'Could not approve the transfer')),
    });
  };

  return (
    <>
      <Modal
        isOpen={transfer !== null && !isVerifying}
        onClose={onClose}
        title={transfer ? `Approve ${transfer.reference}` : 'Approve Transfer'}
        description={
          transfer
            ? `Approving sends the stock out of ${transfer.sourceName} now. It reaches ${transfer.destinationName} when it is received.`
            : undefined
        }
        width="max-w-xl"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={onClose} disabled={isApproving}>
              Close
            </Button>
            <Button onClick={approve} isLoading={isApproving} loadingText="Approving...">
              Approve
            </Button>
          </div>
        }
      >
        {transfer && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-4">
              <Detail label="From" value={transfer.sourceName} />
              <Detail label="To" value={transfer.destinationName} />
              <Detail label="Transfer Date" value={formatDate(transfer.date)} />
            </div>
            <div className="overflow-hidden rounded-xl border border-gray-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-xs font-bold text-gray-900">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Quantity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {transfer.lines.map((l) => {
                    const item = items.find((i) => i.id === l.itemId);
                    return (
                      <tr key={l.id}>
                        <td className="px-3 py-2">
                          <span className="block font-semibold text-gray-900">
                            {item?.name ?? 'Item'}
                          </span>
                          {l.variant && <span className="text-xs text-gray-500">{l.variant}</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-gray-900">
                          {formatNumber(l.requestedQuantity)} {unitSymbol(item?.unitId)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {transfer.notes && (
              <p className="text-sm text-gray-600">
                <span className="font-semibold text-gray-900">Notes: </span>
                {transfer.notes}
              </p>
            )}
          </div>
        )}
      </Modal>
      {verificationModal}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="block text-xs font-semibold text-gray-500">{label}</span>
      <span className="block truncate text-sm font-semibold text-gray-900">{value}</span>
    </div>
  );
}
