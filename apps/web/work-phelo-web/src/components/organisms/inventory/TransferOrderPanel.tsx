'use client';

import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { NumberField } from '@/components/atoms/NumberField';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { FormField } from '@/components/molecules/shared/FormField';
import { ApprovePromptModal } from '@/components/organisms/inventory/ApprovePromptModal';
import { useInventoryItems, stockStatusTag } from '@/hooks/inventory/useInventoryItems';
import { useItemVariantsMap } from '@/hooks/inventory/useItemVariants';
import { useInventoryWarehouses } from '@/hooks/inventory/useInventoryWarehouses';
import { useStockPositions } from '@/hooks/inventory/useStockBalances';
import { useTransfers, type Transfer } from '@/hooks/inventory/useTransfers';
import { useVariantBalances } from '@/hooks/inventory/useItemVariants';
import { variantStockAt } from '@/lib/inventoryVariants';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

interface FormValues {
  reference: string;
  date: string;
  sourceId: string;
  destinationId: string;
  notes: string;
}

interface LineRow {
  key: string;
  itemId: string;
  variant: string;
  quantity: number;
}

let rowCounter = 0;
const newLine = (): LineRow => ({
  key: `trf-line-${++rowCounter}`,
  itemId: '',
  variant: '',
  quantity: 0,
});

const LINE_GRID =
  'grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,0.8fr)_30px]';

const today = () => new Date().toISOString().slice(0, 10);
const blankForm = (): FormValues => ({
  reference: '',
  date: today(),
  sourceId: '',
  destinationId: '',
  notes: '',
});
const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

interface TransferOrderPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** A transfer still waiting for approval, to change instead of placing a new one. */
  transfer?: Transfer | null;
}

/**
 * Places a transfer order between two warehouses, or changes one still waiting for approval.
 * It is saved for approval and moves no stock: the stock leaves the source when the order is
 * approved and reaches the destination when it is received. Open it with a different `key` per
 * transfer so the form starts from that transfer.
 */
export function TransferOrderPanel({ isOpen, onClose, transfer }: TransferOrderPanelProps) {
  const editing = !!transfer;
  const { items } = useInventoryItems();
  const { warehouses } = useInventoryWarehouses();
  const { canAt } = useWarehouseAccess();
  const variantsByItem = useItemVariantsMap();
  const { positions } = useStockPositions();
  const toast = useToast();
  const { balances: variantBalances } = useVariantBalances();
  const { createTransfer, updateTransfer, isCreating, isUpdating, approveTransfer, isApproving } =
    useTransfers();
  // The transfer just placed, while the person who can approve it decides whether to do so now.
  const [justPlaced, setJustPlaced] = useState<{ id: string; reference: string } | null>(null);
  const [lines, setLines] = useState<LineRow[]>(() =>
    transfer
      ? transfer.lines.map((l) => ({
          key: `trf-line-${++rowCounter}`,
          itemId: l.itemId,
          variant: l.variant ?? '',
          quantity: l.requestedQuantity,
        }))
      : [newLine()],
  );
  const [showLineErrors, setShowLineErrors] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: transfer
      ? {
          reference: transfer.reference,
          date: transfer.date,
          sourceId: transfer.sourceId,
          destinationId: transfer.destinationId,
          notes: transfer.notes ?? '',
        }
      : blankForm(),
  });
  const sourceId = useWatch({ control, name: 'sourceId' });

  const itemOptions = useMemo(
    () =>
      items
        .filter((i) => i.status === 'ACTIVE')
        .map((i) => ({ value: i.id, label: i.name, sublabel: i.sku, ...stockStatusTag(i) })),
    [items],
  );
  const warehouseOptions = useMemo(
    () =>
      warehouses
        .filter((w) => w.status === 'ACTIVE')
        .map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
    [warehouses],
  );
  // Stock is sent from the user's own warehouses, to any warehouse.
  const sourceOptions = warehouseOptions.filter((w) => canAt('transfers:CREATE', w.value));

  const updateLine = (key: string, patch: Partial<LineRow>) =>
    setLines((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const held = (itemId: string) => positions.get(itemId)?.get(sourceId) ?? 0;
  // What a line can send from the source: its variant's stock (never more than the item holds),
  // or, with no variant, the stock no variant accounts for. Lines of one item share the item's stock.
  const itemVariantStock = (itemId: string) =>
    variantBalances
      .filter((b) => b.itemId === itemId && b.locationId === sourceId)
      .reduce((n, b) => n + b.quantity, 0);
  const availableFor = (l: LineRow) => {
    const total = held(l.itemId);
    if (l.variant)
      return Math.max(
        0,
        Math.min(variantStockAt(variantBalances, l.itemId, sourceId, l.variant), total),
      );
    const tagged = itemVariantStock(l.itemId);
    return tagged > 0 ? Math.max(0, total - tagged) : total;
  };
  const stockError = (l: LineRow) => {
    if (!l.itemId || !sourceId || l.quantity <= 0) return undefined;
    const available = availableFor(l);
    if (l.quantity > available)
      return l.variant
        ? `Only ${formatNumber(available)} of this variant`
        : itemVariantStock(l.itemId) > 0
          ? `Only ${formatNumber(available)} with no variant: choose a variant`
          : `Only ${formatNumber(available)} in stock`;
    const asked = lines.filter((x) => x.itemId === l.itemId).reduce((n, x) => n + x.quantity, 0);
    return asked > held(l.itemId) ? `Only ${formatNumber(held(l.itemId))} in stock` : undefined;
  };

  const handleClose = () => {
    reset(blankForm());
    setLines([newLine()]);
    setShowLineErrors(false);
    onClose();
  };

  const onSubmit = async (values: FormValues) => {
    setShowLineErrors(true);
    if (lines.some((l) => !l.itemId || l.quantity <= 0)) return;
    if (lines.some((l) => stockError(l))) return;
    const keys = lines.map((l) => `${l.itemId}\u0000${l.variant.toLowerCase()}`);
    if (new Set(keys).size !== keys.length) {
      toast.error('An item and variant can only appear once on a transfer');
      return;
    }
    try {
      const body = {
        reference: values.reference.trim() || null,
        date: values.date,
        sourceId: values.sourceId,
        destinationId: values.destinationId,
        notes: values.notes.trim() || null,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          variant: l.variant.trim() || null,
          quantity: l.quantity,
        })),
      };
      if (transfer) {
        await updateTransfer(transfer.id, body);
        toast.success('Transfer updated');
        handleClose();
        return;
      }
      const placed = await createTransfer(body);
      handleClose();
      if (canAt('transfers:EDIT', placed.sourceLocationId))
        setJustPlaced({ id: placed.id, reference: placed.reference });
      else toast.success('Transfer created and sent for approval');
    } catch (err) {
      toast.error(
        extractError(
          err,
          transfer ? 'Could not update the transfer' : 'Could not create the transfer',
        ),
      );
    }
  };

  const { verifyThen, isVerifying, verificationModal } = useApprovalVerification();
  const approveNow = () => {
    if (!justPlaced) return;
    const { id, reference } = justPlaced;
    verifyThen({
      path: `/transfers/${id}`,
      subject: reference ?? 'the transfer',
      approve: async (proof) => {
        await approveTransfer(id, proof);
        toast.success('Transfer approved');
        setJustPlaced(null);
      },
      onFailed: (err) => {
        toast.error(extractError(err, 'Could not approve the transfer'));
        setJustPlaced(null);
      },
    });
  };

  return (
    <>
      <SidePanel
        isOpen={isOpen}
        onClose={handleClose}
        title={editing ? `Edit ${transfer?.reference ?? 'Transfer'}` : 'Transfer Stock'}
        description="Send stock from one warehouse to another. Nothing moves until the transfer is approved; approving sends the stock, and it reaches the destination when it is received."
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmit(onSubmit)}
              isLoading={isCreating || isUpdating}
              loadingText="Saving..."
            >
              {editing ? 'Save Changes' : 'Create Transfer'}
            </Button>
          </div>
        }
      >
        <div className="mt-2 flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="min-w-0 flex-1">
              <FormField
                label="Reference"
                registration={register('reference', {
                  maxLength: { value: 64, message: 'Reference cannot exceed 64 characters' },
                })}
                error={errors.reference}
                placeholder="Auto-generated if left blank"
              />
            </div>
            <div className="min-w-0 flex-1">
              <Controller
                control={control}
                name="date"
                rules={{ required: 'Date is required' }}
                render={({ field, fieldState }) => (
                  <DatePicker
                    label="Transfer Date"
                    value={field.value}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                  />
                )}
              />
            </div>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="min-w-0 flex-1">
              <Controller
                control={control}
                name="sourceId"
                rules={{ required: 'Select the warehouse to send from' }}
                render={({ field, fieldState }) => (
                  <SearchSelect
                    label="From"
                    placeholder="Select warehouse"
                    options={sourceOptions}
                    value={field.value}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                  />
                )}
              />
            </div>
            <div className="min-w-0 flex-1">
              <Controller
                control={control}
                name="destinationId"
                rules={{
                  required: 'Select the warehouse to send to',
                  validate: (v) => v !== sourceId || 'Must differ from the source',
                }}
                render={({ field, fieldState }) => (
                  <SearchSelect
                    label="To"
                    placeholder="Select warehouse"
                    options={warehouseOptions.filter((w) => w.value !== sourceId)}
                    value={field.value}
                    onChange={field.onChange}
                    error={fieldState.error?.message}
                  />
                )}
              />
            </div>
          </div>

          <FormField
            label="Notes"
            type="textarea"
            rows={2}
            registration={register('notes', {
              maxLength: { value: 500, message: 'Notes cannot exceed 500 characters' },
            })}
            error={errors.notes}
            placeholder="Optional notes about this transfer"
          />

          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold text-gray-900">Items</span>
            <div className="overflow-hidden rounded-xl border border-gray-200">
              <div className={cn(LINE_GRID, 'hidden bg-gray-50 px-2.5 py-2 sm:grid')}>
                {['Item', 'Variant', 'Qty'].map((h) => (
                  <span key={h} className="text-xs font-bold text-gray-900">
                    {h}
                  </span>
                ))}
                <span aria-hidden />
              </div>
              <div className="divide-y divide-gray-200">
                {lines.map((line) => {
                  const variants = variantsByItem[line.itemId] ?? [];
                  const available = line.itemId && sourceId ? availableFor(line) : null;
                  const lineStockError = stockError(line);
                  return (
                    <div key={line.key} className={cn(LINE_GRID, 'items-start px-2.5 py-2')}>
                      <div className="flex flex-col gap-1">
                        <SearchSelect
                          placeholder="Select item…"
                          options={itemOptions}
                          value={line.itemId}
                          onChange={(v) => updateLine(line.key, { itemId: v, variant: '' })}
                          error={showLineErrors && !line.itemId ? 'Select an item' : undefined}
                        />
                        {available !== null && (
                          <span
                            className={cn(
                              'text-xs font-semibold',
                              line.quantity > available ? 'text-amber-600' : 'text-gray-500',
                            )}
                          >
                            {formatNumber(available)}
                            {line.variant ? ` of ${line.variant}` : ''} at the source
                          </span>
                        )}
                      </div>
                      <SearchSelect
                        placeholder={
                          !line.itemId
                            ? 'Select item first'
                            : variants.length
                              ? 'Select variant'
                              : 'No variants'
                        }
                        disabled={!line.itemId || !variants.length}
                        options={variants.map((v) => ({ value: v, label: v }))}
                        value={line.variant}
                        onChange={(v) => updateLine(line.key, { variant: v })}
                      />
                      <NumberField
                        ariaLabel="Quantity"
                        className="w-full py-2"
                        placeholder="0"
                        decimals={4}
                        keepTyped
                        value={line.quantity}
                        onChange={(v) => updateLine(line.key, { quantity: v })}
                        error={
                          showLineErrors && line.quantity <= 0 ? 'Enter a quantity' : lineStockError
                        }
                      />
                      <div className="flex h-9.5 items-center">
                        {lines.length > 1 ? (
                          <button
                            type="button"
                            aria-label="Remove line"
                            title="Remove line"
                            onClick={() =>
                              setLines((rows) => rows.filter((r) => r.key !== line.key))
                            }
                            className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 size={18} />
                          </button>
                        ) : (
                          <span className="block w-7.5" aria-hidden />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLines((r) => [...r, newLine()])}
              >
                Add Item
              </Button>
            </div>
          </div>
        </div>
      </SidePanel>
      <ApprovePromptModal
        isOpen={justPlaced !== null && !isVerifying}
        title="Transfer Created"
        description={`${justPlaced?.reference ?? 'The transfer'} is waiting for approval. Approving it sends the stock from the source. Approve it now?`}
        isApproving={isApproving}
        onApprove={approveNow}
        onLater={() => {
          toast.success('Transfer created, waiting for approval');
          setJustPlaced(null);
        }}
      />
      {verificationModal}
    </>
  );
}
