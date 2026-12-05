'use client';

import { useMemo, useState } from 'react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { NumberField } from '@/components/atoms/NumberField';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useStockPositions } from '@/hooks/inventory/useStockBalances';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import {
  lineToDispatch,
  useTransfers,
  type Transfer,
  type TransferLine,
} from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { formatDate } from '@/lib/formatters';

const today = () => new Date().toISOString().slice(0, 10);
const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

interface DispatchTransferPanelProps {
  /** The transfer being dispatched; null while closed. */
  transfer: Transfer | null;
  onClose: () => void;
}

/**
 * Sends stock from the source warehouse, line by line, up to what was requested and not yet
 * sent. The stock leaves the source now and stays on its way until it is received.
 */
export function DispatchTransferPanel({ transfer, onClose }: DispatchTransferPanelProps) {
  const toast = useToast();
  const { items } = useInventoryItems();
  const { positions } = useStockPositions();
  const unitSymbol = useUnitSymbol();
  const { dispatchTransfer, isDispatching } = useTransfers();
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  // Each line starts by sending everything not yet sent.
  const [quantity, setQuantity] = useState<Record<string, number>>(() =>
    Object.fromEntries((transfer?.lines ?? []).map((l) => [l.id, lineToDispatch(l)])),
  );

  const lines = useMemo(() => transfer?.lines ?? [], [transfer]);
  const itemOf = (id: string) => items.find((i) => i.id === id);
  const qty = (l: TransferLine, n: number) =>
    `${formatNumber(n)} ${unitSymbol(itemOf(l.itemId)?.unitId)}`;
  const heldAtSource = (l: TransferLine) =>
    transfer ? (positions.get(l.itemId)?.get(transfer.sourceId) ?? 0) : 0;
  // The same item on two lines (different variants) draws on one stock figure.
  const sendingItem = (itemId: string) =>
    lines.reduce((sum, x) => (x.itemId === itemId ? sum + (quantity[x.id] ?? 0) : sum), 0);

  const lineError = (l: TransferLine) =>
    (quantity[l.id] ?? 0) > lineToDispatch(l)
      ? `Only ${qty(l, lineToDispatch(l))} left to dispatch`
      : undefined;
  const stockWarning = (l: TransferLine) =>
    (quantity[l.id] ?? 0) > 0 && sendingItem(l.itemId) > heldAtSource(l)
      ? `The source holds ${formatNumber(heldAtSource(l))}`
      : undefined;

  const save = async () => {
    if (!transfer) return;
    setShowErrors(true);
    if (!date || lines.some(lineError)) return;
    const sending = lines.filter((l) => (quantity[l.id] ?? 0) > 0);
    if (!sending.length) {
      toast.error('Enter a quantity to dispatch for at least one item');
      return;
    }
    try {
      await dispatchTransfer(transfer.id, {
        date,
        notes: notes.trim() || null,
        lines: sending.map((l) => ({ lineId: l.id, quantity: quantity[l.id] })),
      });
      toast.success('Stock dispatched from the source warehouse');
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not dispatch the transfer'));
    }
  };

  return (
    <SidePanel
      isOpen={transfer !== null}
      onClose={onClose}
      title={transfer ? `Dispatch ${transfer.reference}` : 'Dispatch Transfer'}
      description="Enter what is being sent now. It leaves the source warehouse and stays on its way until the destination receives it."
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={isDispatching}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={isDispatching} loadingText="Saving...">
            Dispatch Items
          </Button>
        </div>
      }
    >
      {transfer && (
        <div className="mt-2 flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Summary label="From" value={transfer.sourceName} />
            <Summary label="To" value={transfer.destinationName} />
            <Summary label="Transfer Date" value={formatDate(transfer.date)} />
          </div>
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="min-w-0 flex-1">
              <DatePicker
                label="Date Dispatched"
                value={date}
                onChange={setDate}
                disableFuture
                error={showErrors && !date ? 'Date is required' : undefined}
              />
            </div>
            <div className="min-w-0 flex-1">
              <span className="mb-1 block text-sm font-semibold text-gray-900">Notes</span>
              <Input
                aria-label="Notes"
                placeholder="Optional"
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold text-gray-900">Items</span>
            {lines.map((l) => (
              <div
                key={l.id}
                className="flex flex-col gap-3 rounded-xl border border-gray-200 p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <span className="block truncate text-sm font-bold text-gray-900">
                    {itemOf(l.itemId)?.name ?? 'Item'}
                  </span>
                  {l.variant && (
                    <span className="block truncate text-xs text-gray-500">{l.variant}</span>
                  )}
                  <span className="mt-1 block text-xs font-semibold text-gray-500">
                    Requested {qty(l, l.requestedQuantity)} · Dispatched{' '}
                    {qty(l, l.dispatchedQuantity)} · At source {qty(l, heldAtSource(l))}
                  </span>
                  {stockWarning(l) && (
                    <span className="block text-xs font-semibold text-amber-600">
                      {stockWarning(l)}
                    </span>
                  )}
                </div>
                <div className="w-full sm:w-40">
                  <span className="mb-1 block text-xs font-semibold text-gray-600">
                    Qty to Dispatch
                  </span>
                  <NumberField
                    ariaLabel="Quantity to dispatch"
                    className="w-full"
                    placeholder="0"
                    decimals={4}
                    keepTyped
                    value={quantity[l.id] ?? 0}
                    disabled={lineToDispatch(l) === 0}
                    onChange={(v) => setQuantity((q) => ({ ...q, [l.id]: v }))}
                    error={lineError(l)}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </SidePanel>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span className="block text-xs font-semibold text-gray-500">{label}</span>
      <span className="block truncate text-sm font-semibold text-gray-900">{value}</span>
    </div>
  );
}
