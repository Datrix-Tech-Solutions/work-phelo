'use client';

import { useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { extractError } from '@/lib/extractError';
import { useToast } from '@/hooks/useToast';
import { downloadCodesExport, downloadItemsExport } from '@/lib/inventory/itemExport';
import type { InventoryItem } from '@/hooks/inventory/useInventoryItems';
import {
  useItemVariants,
  useItemVariantsMap,
  useVariantBalances,
} from '@/hooks/inventory/useItemVariants';
import { useStockPositions } from '@/hooks/inventory/useStockBalances';
import { downloadLabelsPdf, type BarcodeLabel } from '@/lib/inventory/barcodeLabels';
import { variantStock, variantStockAt } from '@/lib/inventoryVariants';
import { useInventoryCategories } from '@/hooks/inventory/useInventoryCategories';
import { useSubcategories } from '@/hooks/inventory/useCategorySubcategories';
import { useInventoryUnits } from '@/hooks/inventory/useInventoryUnits';

interface ItemExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The items to export: those the items page is showing after its search and filters. */
  items: InventoryItem[];
  /** The warehouse the page is filtered to, or '' for all. Labels then count its stock only. */
  warehouseId: string;
}

const OPTIONS = [
  { value: 'products', label: 'Products', hint: 'Every item with its details and prices.' },
  { value: 'codes', label: 'Codes', hint: 'Item names with their SKUs and barcodes only.' },
  {
    value: 'labels',
    label: 'Barcode labels',
    hint: 'A PDF with one label for each unit in stock.',
  },
] as const;

/** Pick what to export. Products has a row per variant; Codes lists each item's name and SKU;
 *  Barcode labels is a PDF with as many labels as the table shows in stock. */
export function ItemExportDialog({ isOpen, onClose, items, warehouseId }: ItemExportDialogProps) {
  const toast = useToast();
  const [choice, setChoice] = useState<(typeof OPTIONS)[number]['value']>('products');
  const [isExporting, setIsExporting] = useState(false);
  const variantsByItem = useItemVariantsMap();
  const { variants } = useItemVariants();
  const { categories } = useInventoryCategories();
  const { subcategories } = useSubcategories();
  const { units } = useInventoryUnits();
  const { balances } = useVariantBalances();
  const { positions } = useStockPositions();

  // Labels per variant follow its stock; stock under no variant takes the item's own barcode, so
  // the labels add up to the table's Current Stock. Part units round up.
  const labels: BarcodeLabel[] = [];
  let withoutBarcode = 0;
  if (choice === 'labels') {
    for (const item of items) {
      const shown = warehouseId
        ? (positions.get(item.id)?.get(warehouseId) ?? 0)
        : item.currentStock;
      const names = new Set([
        ...(variantsByItem[item.id] ?? []),
        ...variantStock(balances, item.id).keys(),
      ]);
      let rest = shown;
      const add = (code: string | null | undefined, subtitle: string, stock: number) => {
        // Rounded first so float noise from adding decimals doesn't add a label.
        const copies = Math.ceil(Math.round(stock * 10000) / 10000);
        if (copies <= 0) return;
        if (code) labels.push({ code, title: item.name, subtitle, copies });
        else withoutBarcode += copies;
      };
      for (const name of names) {
        const stock = warehouseId
          ? variantStockAt(balances, item.id, warehouseId, name)
          : (variantStock(balances, item.id).get(name) ?? 0);
        rest -= stock;
        const variant = variants.find((v) => v.itemId === item.id && v.name === name);
        add(variant?.barcode, `${name} · ${item.sku}`, stock);
      }
      add(item.barcode, item.sku, rest);
    }
  }
  const labelCount = labels.reduce((n, l) => n + l.copies, 0);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      if (choice === 'labels') {
        await downloadLabelsPdf(labels);
      } else if (choice === 'codes') {
        await downloadCodesExport(items);
      } else {
        await downloadItemsExport(items, {
          variantsByItem,
          variantBarcode: (itemId, name) =>
            variants.find((v) => v.itemId === itemId && v.name === name)?.barcode ?? '',
          categoryName: (id) => categories.find((c) => c.id === id)?.name ?? '',
          subcategoryName: (id) => subcategories.find((s) => s.id === id)?.name ?? '',
          unitName: (id) => units.find((u) => u.id === id)?.name ?? '',
        });
      }
      onClose();
    } catch (err) {
      toast.error(extractError(err, 'Could not export'));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Export Items"
      description={`Choose what to export. Items shown on the page (matching the current search and filters): ${items.length}.`}
      footer={
        <div className="flex w-full items-center justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleExport}
            isLoading={isExporting}
            loadingText="Exporting..."
            disabled={choice === 'labels' && labelCount === 0}
          >
            {choice !== 'labels'
              ? 'Export'
              : `Download ${labelCount.toLocaleString()} label${labelCount === 1 ? '' : 's'} (PDF)`}
          </Button>
        </div>
      }
    >
      <div role="radiogroup" className="flex flex-col gap-3">
        {OPTIONS.map((o) => {
          const selected = choice === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setChoice(o.value)}
              className={`flex flex-col items-start gap-0.5 rounded-lg border px-4 py-3 text-left transition-colors ${
                selected ? 'border-brand bg-brand/5' : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              <span className="text-sm font-semibold text-gray-900">{o.label}</span>
              <span className="text-xs text-gray-500">{o.hint}</span>
            </button>
          );
        })}
      </div>
      {withoutBarcode > 0 && (
        <p className="mt-3 text-xs text-amber-700">
          {withoutBarcode.toLocaleString()} unit{withoutBarcode === 1 ? ' has' : 's have'} no
          barcode yet and will be skipped. Open the item to generate one.
        </p>
      )}
    </Modal>
  );
}
