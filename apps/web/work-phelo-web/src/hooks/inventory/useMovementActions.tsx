'use client';

import { PERMISSION_AREA, useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { DeleteInventoryRecordModal } from '@/components/organisms/inventory/DeleteInventoryRecordModal';
import { downloadCsv } from '@/lib/downloadCsv';
import { MOVEMENT_STATUS_BADGE, MOVEMENT_TYPE_LABEL } from '@/lib/inventoryMovement';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useInventoryUnits } from '@/hooks/inventory/useInventoryUnits';
import { useInventoryWarehouses } from '@/hooks/inventory/useInventoryWarehouses';
import { useCancelledMovementStore } from '@/hooks/inventory/useCancelledMovements';
import { useDeletedMovementStore } from '@/hooks/inventory/useDeletedMovements';
import { useReversedMovementStore } from '@/hooks/inventory/useReversedMovements';
import { useStockMovementDrafts } from '@/hooks/inventory/useStockMovementDrafts';
import { useMovementCorrection, type StockMovement } from '@/hooks/inventory/useStockMovements';
import { extractError } from '@/lib/extractError';
import { useToast } from '@/hooks/useToast';

/**
 * Reverse, cancel, delete, export and delete-draft for a stock movement, shared by the table and
 * details page. Render `modals` once alongside whatever triggers these. What happens to a posted
 * movement is saved in the inventory service, so every user sees it; price adjustments and
 * drafts are kept in this browser only.
 */
export function useMovementActions({ onDeleted }: { onDeleted?: () => void } = {}) {
  const { canAt } = useWarehouseAccess();
  // Changing a movement takes the permission in every warehouse it touched.
  const allowed = (m: StockMovement, action: 'EDIT' | 'DELETE') =>
    [m.fromWarehouseId, m.toWarehouseId]
      .filter(Boolean)
      .every((id) => canAt(`${PERMISSION_AREA[m.type]}:${action}`, id));
  // Only a posted movement can be reversed — not a draft, and not one already reversed.
  const canReverse = (m: StockMovement) =>
    m.status === 'COMPLETED' && !m.kind && allowed(m, 'EDIT');
  // Cancelling or deleting puts the stock back, which a transfer may only do as a new order.
  const canPutBack = (m: StockMovement, action: 'EDIT' | 'DELETE') =>
    m.status === 'COMPLETED' && m.type !== 'TRANSFER' && allowed(m, action);
  const canCancel = (m: StockMovement) => canPutBack(m, 'EDIT');
  const canDelete = (m: StockMovement) => canPutBack(m, 'DELETE');
  const toast = useToast();
  const { items } = useInventoryItems();
  const { units } = useInventoryUnits();
  const { warehouses } = useInventoryWarehouses();
  const markCancelled = useCancelledMovementStore((s) => s.markCancelled);
  const { correctMovement, isPending: isReturning } = useMovementCorrection();
  const markDeleted = useDeletedMovementStore((s) => s.markDeleted);
  const markReversed = useReversedMovementStore((s) => s.markReversed);
  const { deleteDraft } = useStockMovementDrafts();
  const [reverseTarget, setReverseTarget] = useState<StockMovement | null>(null);
  const [deleteMovementTarget, setDeleteMovementTarget] = useState<StockMovement | null>(null);
  const [cancelTarget, setCancelTarget] = useState<StockMovement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StockMovement | null>(null);

  // Price adjustments live in this browser, so what happens to one is recorded here too.
  const apply = async (m: StockMovement, action: 'REVERSED' | 'CANCELLED' | 'DELETED') => {
    if (!m.kind) return correctMovement(m, action);
    if (action === 'REVERSED') markReversed(m.id);
    else if (action === 'CANCELLED') markCancelled(m.id);
    else markDeleted(m.id);
  };

  const exportMovement = (m: StockMovement) => {
    const warehouse = (id: string | null) =>
      id ? (warehouses.find((w) => w.id === id)?.name ?? '') : '';
    const from = warehouse(m.fromWarehouseId) || m.source || '';
    const rows: (string | number | null)[][] = [
      [
        'Reference',
        'Date',
        'Type',
        'Status',
        'From',
        'To',
        'Item',
        'SKU',
        'Unit',
        'Quantity',
        'Unit Cost',
        'Total Value',
      ],
      ...m.lines.map((l) => {
        const item = items.find((i) => i.id === l.itemId);
        const unit = units.find((u) => u.id === item?.unitId);
        return [
          m.reference,
          m.date,
          MOVEMENT_TYPE_LABEL[m.type],
          MOVEMENT_STATUS_BADGE[m.status].label,
          from,
          warehouse(m.toWarehouseId),
          item?.name ?? '',
          item?.sku ?? '',
          unit?.symbol || unit?.name || '',
          l.quantity,
          l.unitCost,
          l.quantity * (l.unitCost ?? 0),
        ];
      }),
    ];
    downloadCsv(`${m.reference}.csv`, rows);
  };

  const modals = (
    <>
      <Modal
        isOpen={reverseTarget !== null}
        onClose={() => setReverseTarget(null)}
        title="Reverse Transaction"
        description={`Mark ${reverseTarget?.reference ?? 'this movement'} as reversed? Everyone will see it as reversed. This does not put the stock back: to do that, cancel or delete the movement instead.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={isReturning}
              loadingText="Reversing..."
              onClick={async () => {
                if (!reverseTarget) return;
                try {
                  await apply(reverseTarget, 'REVERSED');
                } catch (err) {
                  toast.error(extractError(err, 'Could not reverse the transaction'));
                  return;
                }
                toast.success('Transaction reversed');
                setReverseTarget(null);
              }}
            >
              Reverse
            </Button>
          </div>
        }
      />
      <Modal
        isOpen={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        title="Cancel Stock Movement"
        description={`Cancel ${cancelTarget?.reference ?? 'this movement'}? The stock it changed is put back and the movement stays in the list as Cancelled.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Keep Movement
            </Button>
            <Button
              variant="danger"
              isLoading={isReturning}
              loadingText="Cancelling..."
              onClick={async () => {
                if (!cancelTarget) return;
                const target = cancelTarget;
                try {
                  await apply(target, 'CANCELLED');
                } catch (err) {
                  toast.error(extractError(err, 'Could not put the stock back'));
                  return;
                }
                toast.success('Stock movement cancelled');
                setCancelTarget(null);
              }}
            >
              Cancel Movement
            </Button>
          </div>
        }
      />
      <Modal
        isOpen={deleteMovementTarget !== null}
        onClose={() => setDeleteMovementTarget(null)}
        title="Delete Stock Movement"
        description={`Delete ${deleteMovementTarget?.reference ?? 'this movement'}? The stock it changed is put back and the movement is removed from the list.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setDeleteMovementTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={isReturning}
              loadingText="Deleting..."
              onClick={async () => {
                if (!deleteMovementTarget) return;
                const target = deleteMovementTarget;
                try {
                  await apply(target, 'DELETED');
                } catch (err) {
                  toast.error(extractError(err, 'Could not put the stock back'));
                  return;
                }
                toast.success('Stock movement deleted');
                setDeleteMovementTarget(null);
                onDeleted?.();
              }}
            >
              Delete
            </Button>
          </div>
        }
      />
      <DeleteInventoryRecordModal
        kind="Draft"
        name={deleteTarget?.reference ?? null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteDraft(deleteTarget.id);
          toast.success('Draft deleted');
          setDeleteTarget(null);
        }}
      />
    </>
  );

  return {
    canReverse,
    canCancel,
    canDelete,
    exportMovement,
    requestReverse: setReverseTarget,
    requestDelete: setDeleteMovementTarget,
    requestCancel: setCancelTarget,
    requestDeleteDraft: setDeleteTarget,
    modals,
  };
}
