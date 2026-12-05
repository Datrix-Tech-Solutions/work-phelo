'use client';

import { useMemo, useState } from 'react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { NumberField } from '@/components/atoms/NumberField';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import {
  linePending,
  useTransfers,
  type Transfer,
  type TransferLine,
} from '@/hooks/inventory/useTransfers';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { formatDate } from '@/lib/formatters';

interface LineState {
  received: number;
  damaged: number;
  missing: number;
}

const today = () => new Date().toISOString().slice(0, 10);
const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

interface ReceiveTransferPanelProps {
  /** The transfer being received; null while closed. */
  transfer: Transfer | null;
  onClose: () => void;
}

/**
 * Records stock arriving at the destination, line by line. Units that arrived damaged or never
 * arrived are written off at the destination with a stock adjustment, so the stock records stay
 * balanced and the loss shows in the movements.
 */
export function ReceiveTransferPanel({ transfer, onClose }: ReceiveTransferPanelProps) {
  const toast = useToast();
  const { items } = useInventoryItems();
  const unitSymbol = useUnitSymbol();
  const { receiveTransfer, isReceiving } = useTransfers();
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  // Each line starts by taking in everything still on its way.
  const [state, setState] = useState<Record<string, LineState>>(() =>
    Object.fromEntries(
      (transfer?.lines ?? []).map((l) => [
        l.id,
        { received: linePending(l), damaged: 0, missing: 0 },
      ]),
    ),
  );

  const lines = useMemo(
    () => (transfer?.lines ?? []).filter((l) => linePending(l) > 0),
    [transfer],
  );
  const itemOf = (id: string) => items.find((i) => i.id === id);
  const qty = (l: TransferLine, n: number) =>
    `${formatNumber(n)} ${unitSymbol(itemOf(l.itemId)?.unitId)}`;
  const update = (id: string, patch: Partial<LineState>) =>
    setState((s) => ({ ...s, [id]: { ...s[id], ...patch } }));
  const total = (id: string) => {
    const s = state[id];
    return s ? s.received + s.damaged + s.missing : 0;
  };
  const lineError = (l: TransferLine) =>
    total(l.id) > linePending(l) ? `Only ${qty(l, linePending(l))} is in transit` : undefined;
  const written = lines.reduce(
    (sum, l) => sum + (state[l.id]?.damaged ?? 0) + (state[l.id]?.missing ?? 0),
    0,
  );

  const save = async () => {
    if (!transfer) return;
    setShowErrors(true);
    if (!date || lines.some(lineError)) return;
    const receiving = lines.filter((l) => total(l.id) > 0);
    if (!receiving.length) {
      toast.error('Enter a quantity for at least one item');
      return;
    }
    try {
      await receiveTransfer(transfer.id, {
        date,
        notes: notes.trim() || null,
        lines: receiving.map((l) => ({
          lineId: l.id,
          receivedQuantity: state[l.id].received,
          damagedQuantity: state[l.id].damaged,
          missingQuantity: state[l.id].missing,
        })),
      });
      toast.success(
        written > 0
          ? 'Items received. Damaged and missing units were written off'
          : 'Items received into the destination warehouse',
      );
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not receive the transfer'));
    }
  };

  return (
    <SidePanel
      isOpen={transfer !== null}
      onClose={onClose}
      title={transfer ? `Receive ${transfer.reference}` : 'Receive Transfer'}
      description="Enter what arrived, up to what is in transit. Damaged and missing units are written off at the destination with a stock adjustment."
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={isReceiving}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={isReceiving} loadingText="Saving...">
            Receive Items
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
                label="Date Received"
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
            {lines.map((l) => {
              const s = state[l.id];
              return (
                <div
                  key={l.id}
                  className="flex flex-col gap-3 rounded-xl border border-gray-200 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-bold text-gray-900">
                        {itemOf(l.itemId)?.name ?? 'Item'}
                      </span>
                      {l.variant && (
                        <span className="block truncate text-xs text-gray-500">{l.variant}</span>
                      )}
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-gray-500">
                      Dispatched {qty(l, l.dispatchedQuantity)} · In transit{' '}
                      {qty(l, linePending(l))}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <Field label="Received">
                      <NumberField
                        ariaLabel="Quantity received"
                        className="w-full"
                        placeholder="0"
                        decimals={4}
                        keepTyped
                        value={s?.received ?? 0}
                        onChange={(v) => update(l.id, { received: v })}
                        error={lineError(l)}
                      />
                    </Field>
                    <Field label="Damaged">
                      <NumberField
                        ariaLabel="Damaged quantity"
                        className="w-full"
                        placeholder="0"
                        decimals={4}
                        keepTyped
                        value={s?.damaged ?? 0}
                        onChange={(v) => update(l.id, { damaged: v })}
                      />
                    </Field>
                    <Field label="Missing">
                      <NumberField
                        ariaLabel="Missing quantity"
                        className="w-full"
                        placeholder="0"
                        decimals={4}
                        keepTyped
                        value={s?.missing ?? 0}
                        onChange={(v) => update(l.id, { missing: v })}
                      />
                    </Field>
                  </div>
                </div>
              );
            })}
            {written > 0 && (
              <span className="text-right text-sm text-gray-600">
                Written off at the destination
                <span className="ml-2 font-semibold text-gray-900">{formatNumber(written)}</span>
              </span>
            )}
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-semibold text-gray-600">{label}</span>
      {children}
    </div>
  );
}
