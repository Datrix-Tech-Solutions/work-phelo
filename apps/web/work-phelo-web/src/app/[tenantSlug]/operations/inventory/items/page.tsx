'use client';

import { useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import { Suspense, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { Avatar } from '@/components/atoms/Avatar';
import { Badge } from '@/components/atoms/Badge';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { EditItemValueModal } from '@/components/organisms/inventory/EditItemValueModal';
import { EditReorderLevelModal } from '@/components/organisms/inventory/EditReorderLevelModal';
import { PrintBarcodeLabelsModal } from '@/components/organisms/inventory/PrintBarcodeLabelsModal';
import { ItemPanel } from '@/components/organisms/inventory/ItemPanel';
import { ItemExportDialog } from '@/components/organisms/inventory/ItemExportDialog';
import { ItemImportDialog } from '@/components/organisms/inventory/ItemImportDialog';
import { DeleteInventoryRecordModal } from '@/components/organisms/inventory/DeleteInventoryRecordModal';
import { useInventoryCategories } from '@/hooks/inventory/useInventoryCategories';
import { useInventoryWarehouses } from '@/hooks/inventory/useInventoryWarehouses';
import { useStockPositions } from '@/hooks/inventory/useStockBalances';
import { useStockMovements } from '@/hooks/inventory/useStockMovements';
import { useItemVariants } from '@/hooks/inventory/useItemVariants';
import { useToast } from '@/hooks/useToast';
import { formatInventoryValue } from '@/lib/inventoryCurrency';
import { pageHeader, pageContent } from '@/lib/layout';
import {
  useInventoryItems,
  useDeleteInventoryItem,
  getStockStatus,
  STOCK_STATUS_BADGE,
  type InventoryItem,
} from '@/hooks/inventory/useInventoryItems';
import { extractError } from '@/lib/extractError';

const PAGE_SIZE = 10;

const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

function InventoryItemsInner() {
  const { hasRole } = useWarehouseAccess();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const searchParams = useSearchParams();
  // The dashboard's stock panels link here with ?status=LOW_STOCK (or OUT_OF_STOCK).
  const [statusFilter, setStatusFilter] = useState(() => {
    const linked = searchParams.get('status');
    return linked && linked in STOCK_STATUS_BADGE ? linked : '';
  });
  // The dashboard's "Add Item" shortcut arrives with ?new=1.
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [valueTarget, setValueTarget] = useState<InventoryItem | null>(null);
  const [reorderTarget, setReorderTarget] = useState<InventoryItem | null>(null);
  const [editTarget, setEditTarget] = useState<InventoryItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [printTarget, setPrintTarget] = useState<InventoryItem | null>(null);
  const router = useRouter();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const toast = useToast();
  const { items, isLoading } = useInventoryItems();
  const { deleteItem } = useDeleteInventoryItem();
  const { categories } = useInventoryCategories();
  const { warehouses } = useInventoryWarehouses();
  const { positions } = useStockPositions();
  const { variants } = useItemVariants();
  const { movements } = useStockMovements();

  // Per item, from completed movements only. With a warehouse selected, only the movements
  // that touch that warehouse count.
  //   out: units issued out, whatever the purpose
  //   transferred: units moved between warehouses (each transfer counted once)
  //   adjusted: net correction, negative when stock was written down
  const movementTotals = useMemo(() => {
    const totals = new Map<string, { out: number; transferred: number; adjusted: number }>();
    for (const m of movements) {
      if (m.status !== 'COMPLETED') continue;
      if (m.type !== 'STOCK_OUT' && m.type !== 'TRANSFER' && m.type !== 'ADJUSTMENT') continue;
      if (
        warehouseFilter &&
        m.fromWarehouseId !== warehouseFilter &&
        m.toWarehouseId !== warehouseFilter
      )
        continue;
      for (const l of m.lines) {
        const t = totals.get(l.itemId) ?? { out: 0, transferred: 0, adjusted: 0 };
        if (m.type === 'STOCK_OUT') t.out += l.quantity;
        else if (m.type === 'TRANSFER') t.transferred += l.quantity;
        else t.adjusted += l.quantity;
        totals.set(l.itemId, t);
      }
    }
    return totals;
  }, [movements, warehouseFilter]);

  // With a warehouse selected, stock and value are that warehouse's; the status below still
  // judges the item's total, because a reorder level is set per item, not per warehouse.
  const shownStock = (i: InventoryItem) =>
    warehouseFilter ? (positions.get(i.id)?.get(warehouseFilter) ?? 0) : i.currentStock;

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? '—';
  const unitSymbol = useUnitSymbol();

  const term = search.trim().toLowerCase();
  const filtered = items.filter(
    (i) =>
      (!categoryFilter || i.categoryId === categoryFilter) &&
      (!warehouseFilter || i.warehouseIds.includes(warehouseFilter)) &&
      (!statusFilter || getStockStatus(i) === statusFilter) &&
      (!term ||
        i.name.toLowerCase().includes(term) ||
        i.sku.toLowerCase().includes(term) ||
        (i.barcode ?? '').includes(term) ||
        variants.some((v) => v.itemId === i.id && (v.barcode ?? '').includes(term)) ||
        categoryName(i.categoryId).toLowerCase().includes(term)),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: Column<InventoryItem>[] = [
    {
      key: 'item',
      label: 'Item',
      width: 'minmax(180px, 2fr)',
      render: (row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={row.name} avatarUrl={row.imageUrl} size="sm" />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="font-bold text-gray-900 truncate">{row.name}</span>
            <span className="text-xs font-bold text-gray-500 truncate">
              {categoryName(row.categoryId)}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'sku',
      label: 'SKU',
      width: '120px',
      render: (row) => <span className="text-sm text-gray-600 font-mono">{row.sku}</span>,
    },
    {
      key: 'barcode',
      label: 'Barcode',
      width: '140px',
      render: (row) => (
        <span className="text-sm text-gray-600 font-mono">{row.barcode ?? '—'}</span>
      ),
    },
    {
      key: 'currentStock',
      label: 'Current Stock',
      width: '110px',
      render: (row) => (
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-bold text-gray-900">
            {formatNumber(shownStock(row))}{' '}
            <span className="font-semibold text-gray-500">{unitSymbol(row.unitId)}</span>
          </span>
          {/* {warehouseFilter && (
            <span className="text-xs text-gray-500">of {formatNumber(row.currentStock)}</span>
          )} */}
        </div>
      ),
    },
    {
      key: 'stockOut',
      label: 'Stock Out',
      width: '110px',
      render: (row) => {
        const n = movementTotals.get(row.id)?.out ?? 0;
        return (
          <span className="text-sm font-bold text-gray-900">
            {formatNumber(n)}{' '}
            <span className="font-semibold text-gray-500">{unitSymbol(row.unitId)}</span>
          </span>
        );
      },
    },
    {
      key: 'transferred',
      label: 'Transfers',
      width: '110px',
      render: (row) => {
        const n = movementTotals.get(row.id)?.transferred ?? 0;
        return (
          <span className="text-sm font-bold text-gray-900">
            {formatNumber(n)}{' '}
            <span className="font-semibold text-gray-500">{unitSymbol(row.unitId)}</span>
          </span>
        );
      },
    },
    {
      key: 'adjusted',
      label: 'Adjustments',
      width: '110px',
      render: (row) => {
        const n = movementTotals.get(row.id)?.adjusted ?? 0;
        return (
          <span className="text-sm font-bold text-gray-900">
            {n > 0 ? '+' : ''}
            {formatNumber(n)}{' '}
            <span className="font-semibold text-gray-500">{unitSymbol(row.unitId)}</span>
          </span>
        );
      },
    },
    {
      key: 'reorderLevel',
      label: 'Reorder Level',
      width: '110px',
      render: (row) => (
        <span className="text-sm font-extrabold text-gray-600">
          {row.reorderLevel === null ? (
            '—'
          ) : (
            <>
              {formatNumber(row.reorderLevel)}{' '}
              <span className="font-semibold text-gray-500">{unitSymbol(row.unitId)}</span>
            </>
          )}
        </span>
      ),
    },
    {
      key: 'value',
      label: 'Value',
      width: '150px',
      className: 'text-right pr-4',
      render: (row) => (
        <span className="text-sm font-semibold text-gray-900">
          {formatInventoryValue(shownStock(row) * (row.costPrice ?? 0))}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: '100px',
      render: (row) => {
        const { label, variant } = STOCK_STATUS_BADGE[getStockStatus(row)];
        return <Badge variant={variant} label={label} />;
      },
    },
  ];

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteItem(deleteTarget.id);
    } catch (err) {
      toast.error(extractError(err, 'Could not deactivate item'));
      return;
    }
    toast.success('Item deactivated');
    setDeleteTarget(null);
  };

  return (
    <>
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-semibold text-gray-900">Inventory</h1>
      </div>

      <div className={`${pageContent} flex flex-col`}>
        <DataTable
          columns={columns}
          rowActions={(row) => [
            { label: 'Print Labels', onClick: () => setPrintTarget(row) },
            ...(hasRole('items:EDIT')
              ? [
                  { label: 'Edit', onClick: () => setEditTarget(row) },
                  { label: 'Edit Value', onClick: () => setValueTarget(row) },
                  { label: 'Edit Reorder Level', onClick: () => setReorderTarget(row) },
                  { label: 'Delete', danger: true, onClick: () => setDeleteTarget(row) },
                ]
              : []),
          ]}
          data={rows}
          onRowClick={(row) => router.push(`/${tenantSlug}/operations/inventory/items/${row.id}`)}
          isLoading={isLoading}
          emptyMessage="No inventory items found"
          searchPlaceholder="Search by item, SKU, barcode or category..."
          searchValue={search}
          onSearch={(q) => {
            setSearch(q);
            setPage(1);
          }}
          extraFilters={
            <div className="flex items-center gap-2">
              <div className="w-44">
                <SearchSelect
                  placeholder="Category"
                  allLabel="All Categories"
                  showAllOption
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  value={categoryFilter}
                  onChange={(v) => {
                    setCategoryFilter(v);
                    setPage(1);
                  }}
                />
              </div>
              <div className="w-44">
                <SearchSelect
                  placeholder="Warehouse"
                  allLabel="All Warehouses"
                  showAllOption
                  options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                  value={warehouseFilter}
                  onChange={(v) => {
                    setWarehouseFilter(v);
                    setPage(1);
                  }}
                />
              </div>
              <div className="w-40">
                <SearchSelect
                  placeholder="Status"
                  allLabel="All Statuses"
                  showAllOption
                  clearable={false}
                  options={Object.entries(STOCK_STATUS_BADGE).map(([value, { label }]) => ({
                    value,
                    label,
                  }))}
                  value={statusFilter}
                  onChange={(v) => {
                    setStatusFilter(v);
                    setPage(1);
                  }}
                />
              </div>
            </div>
          }
          secondaryButtons={[
            ...(hasRole('items:CREATE')
              ? [{ label: 'Import', onClick: () => setImportOpen(true) }]
              : []),
            { label: 'Export', onClick: () => setExportOpen(true) },
          ]}
          actionButton={
            hasRole('items:CREATE')
              ? { label: 'Add Item', onClick: () => setModalOpen(true) }
              : undefined
          }
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          noInternalScroll
        />
      </div>

      <ItemPanel
        isOpen={modalOpen || !!editTarget}
        onClose={() => {
          setModalOpen(false);
          setEditTarget(null);
        }}
        item={editTarget}
      />
      <ItemImportDialog isOpen={importOpen} onClose={() => setImportOpen(false)} />
      <ItemExportDialog
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        items={filtered}
        warehouseId={warehouseFilter}
      />
      <EditItemValueModal
        key={`value-${valueTarget?.id ?? 'none'}`}
        item={valueTarget}
        onClose={() => setValueTarget(null)}
      />
      <EditReorderLevelModal
        key={`reorder-${reorderTarget?.id ?? 'none'}`}
        item={reorderTarget}
        onClose={() => setReorderTarget(null)}
      />
      <PrintBarcodeLabelsModal
        key={`print-${printTarget?.id ?? 'none'}`}
        item={printTarget}
        variants={variants}
        onClose={() => setPrintTarget(null)}
      />
      <DeleteInventoryRecordModal
        kind="Item"
        name={deleteTarget?.name ?? null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

export default function InventoryItemsPage() {
  return (
    <Suspense>
      <InventoryItemsInner />
    </Suspense>
  );
}
