'use client';

import { useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { useToast } from '@/hooks/useToast';
import { printLabels } from '@/lib/inventory/barcodeLabels';
import type { InventoryItem } from '@/hooks/inventory/useInventoryItems';
import type { ItemVariant } from '@/hooks/inventory/useItemVariants';

interface PrintBarcodeLabelsModalProps {
  /** The item whose labels are printed; null while closed. */
  item: InventoryItem | null;
  /** All variants; the item's active ones are listed. */
  variants: ItemVariant[];
  onClose: () => void;
}

interface Row {
  key: string;
  label: string;
  code: string | null;
  subtitle: string;
}

/** Choose the item and/or its variants to print barcode labels for, and how many of each. */
export function PrintBarcodeLabelsModal({ item, variants, onClose }: PrintBarcodeLabelsModalProps) {
  const toast = useToast();
  // The page remounts this modal per item (keyed by item id), so state starts fresh.
  const [copies, setCopies] = useState<Record<string, string>>({});

  const rows: Row[] = item
    ? [
        { key: 'item', label: item.name, code: item.barcode, subtitle: item.sku },
        ...variants
          .filter((v) => v.itemId === item.id && v.status === 'ACTIVE')
          .map((v) => ({
            key: v.id,
            label: v.name,
            code: v.barcode,
            subtitle: `${v.name} · ${item.sku}`,
          })),
      ]
    : [];

  const countOf = (key: string) => {
    const n = Math.floor(Number(copies[key] ?? '1'));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 500) : 0;
  };
  const total = rows.reduce((sum, r) => sum + (r.code ? countOf(r.key) : 0), 0);

  const handlePrint = () => {
    if (!item || total === 0) return;
    try {
      printLabels(
        rows
          .filter((r) => r.code && countOf(r.key) > 0)
          .map((r) => ({
            code: r.code as string,
            title: item.name,
            subtitle: r.subtitle,
            copies: countOf(r.key),
          })),
      );
      onClose();
    } catch {
      toast.error('Could not create the barcode labels');
    }
  };

  return (
    <Modal
      isOpen={item !== null}
      onClose={onClose}
      title="Print Barcode Labels"
      description={
        item ? `Set how many labels to print for ${item.name} and each variant.` : undefined
      }
      width="max-w-lg"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handlePrint} disabled={total === 0}>
            {total === 0 ? 'Print' : `Print ${total} label${total === 1 ? '' : 's'}`}
          </Button>
        </div>
      }
    >
      <div className="mt-4 flex flex-col divide-y divide-gray-100">
        {rows.map((r, i) => (
          <div key={r.key} className="flex items-center justify-between gap-4 py-3">
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-bold text-gray-900">
                {i === 0 ? 'Item' : 'Variant'}: {r.label}
              </span>
              <span className="font-mono text-xs text-gray-500">
                {r.code ?? 'No barcode yet — generate one first'}
              </span>
            </div>
            <div className="w-24 shrink-0">
              <Input
                label="Copies"
                type="number"
                min={0}
                max={500}
                disabled={!r.code}
                value={copies[r.key] ?? '1'}
                onChange={(e) => setCopies((c) => ({ ...c, [r.key]: e.target.value }))}
              />
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
