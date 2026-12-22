'use client';

import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { useOrderRights } from '@/hooks/inventory/useWarehouseAccess';
import { useUnitSymbol } from '@/hooks/inventory/useUnitSymbol';
import { useCrumbs } from '@/hooks/inventory/useCrumbs';
import { InventoryBreadcrumb } from '@/components/molecules/inventory/InventoryBreadcrumb';
import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/atoms/Badge';
import { Button } from '@/components/atoms/Button';
import { CollapsibleOverview } from '@/components/atoms/CollapsibleOverview';
import { DetailField } from '@/components/atoms/DetailField';
import { CancelPurchaseOrderModal } from '@/components/organisms/inventory/CancelPurchaseOrderModal';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { StockMovementsTable } from '@/components/organisms/inventory/StockMovementsTable';
import { SupplierPaymentPanel } from '@/components/organisms/inventory/SupplierPaymentPanel';
import { DataTable, type Column } from '@/components/organisms/shared/DataTable';
import { PurchaseOrderTimeline } from '@/components/organisms/inventory/PurchaseOrderTimeline';
import { RecordInvoicePanel } from '@/components/organisms/inventory/RecordInvoicePanel';
import { RejectPurchaseOrderModal } from '@/components/organisms/inventory/RejectPurchaseOrderModal';
import { ClosePurchaseOrderModal } from '@/components/organisms/inventory/ClosePurchaseOrderModal';
import { ReceivePurchaseOrderPanel } from '@/components/organisms/inventory/ReceivePurchaseOrderPanel';
import { useUserNames } from '@/hooks/inventory/useUserNames';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { useInventoryItems } from '@/hooks/inventory/useInventoryItems';
import { useStockMovements } from '@/hooks/inventory/useStockMovements';
import { useInventoryWarehouses } from '@/hooks/inventory/useInventoryWarehouses';
import {
  PURCHASE_ORDER_STATUS_BADGE,
  canApproveOrder,
  canCancelOrder,
  canCloseOrder,
  canRecordInvoice,
  purchaseOrderInvoiced,
  type PurchaseInvoice,
  canPay,
  PAYMENT_METHOD_LABEL,
  purchaseOrderBalance,
  canReceive,
  purchaseOrderAmountOwed,
  usePurchaseOrders,
  type PurchaseOrderLine,
  type PurchaseOrderPayment,
} from '@/hooks/inventory/usePurchaseOrders';
import { formatDate } from '@/lib/formatters';
import { formatInventoryValue } from '@/lib/inventoryCurrency';
import { pageContent, pageHeader } from '@/lib/layout';

const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

export default function PurchaseOrderDetailsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = use(params);
  const base = `/${tenantSlug}/operations/inventory`;
  const { link } = useCrumbs();
  const { purchaseOrders, isLoading, approvePurchaseOrder, isApproving } = usePurchaseOrders();
  const { verifyThen, verificationModal } = useApprovalVerification();
  const { items } = useInventoryItems();
  const unitSymbol = useUnitSymbol();
  const { warehouses } = useInventoryWarehouses();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const toast = useToast();
  const userName = useUserNames();
  const rightsFor = useOrderRights();
  const [tab, setTab] = useState('items');
  const { movements } = useStockMovements();

  const order = purchaseOrders.find((o) => o.id === id);

  const approve = () => {
    if (!order) return;
    verifyThen({
      path: `/purchase-orders/${order.id}`,
      subject: order.reference,
      approve: async (proof) => {
        await approvePurchaseOrder(order.id, proof);
        toast.success('Purchase order approved');
      },
      onFailed: (err) => toast.error(extractError(err, 'Could not approve the order')),
    });
  };

  // Stock ins posted when items were received against this order's lines.
  const receipts = useMemo(() => {
    const lineIds = new Set(order?.lines.map((l) => l.id));
    return movements.filter(
      (m) =>
        m.type === 'STOCK_IN' &&
        m.lines.some((l) => l.purchaseOrderLineId && lineIds.has(l.purchaseOrderLineId)),
    );
  }, [movements, order]);

  if (!isLoading && !order) {
    return (
      <div className={`${pageHeader} flex flex-col gap-3 text-sm text-gray-500`}>
        <span>Purchase order not found.</span>
        <Link href={`${base}/purchase-orders`} className="text-brand hover:underline w-fit">
          Back to purchase orders
        </Link>
      </div>
    );
  }

  if (!order) {
    return (
      <div className={`${pageHeader} flex flex-col gap-6`}>
        <div className="h-5 w-64 bg-gray-100 rounded animate-pulse" />
        <div className="h-24 bg-gray-100 rounded animate-pulse" />
      </div>
    );
  }

  const { label, variant } = PURCHASE_ORDER_STATUS_BADGE[order.status];
  const itemName = (itemId: string) => items.find((i) => i.id === itemId)?.name ?? 'Item';
  const itemUnitId = (itemId: string) => items.find((i) => i.id === itemId)?.unitId;
  const warehouseName = warehouses.find((w) => w.id === order.warehouseId)?.name ?? '—';
  const extraUnits = order.lines.reduce((sum, l) => sum + l.extraQuantity, 0);
  const damagedUnits = order.lines.reduce((sum, l) => sum + l.damagedQuantity, 0);

  const money = (n: number) => (
    <span className="text-sm font-semibold text-gray-600">{formatInventoryValue(n)}</span>
  );
  const quantity = (n: number, itemId: string) => (
    <span className="text-sm font-semibold text-gray-500">
      {formatNumber(n)} {unitSymbol(itemUnitId(itemId))}
    </span>
  );
  const lineColumns: Column<PurchaseOrderLine>[] = [
    {
      key: 'item',
      label: 'Item',
      width: 'minmax(180px, 2fr)',
      render: (l) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-bold text-gray-900">{itemName(l.itemId)}</span>
          {l.variant && <span className="truncate text-xs text-gray-500">{l.variant}</span>}
        </div>
      ),
    },
    {
      key: 'ordered',
      label: 'Ordered',
      width: '90px',
      render: (l) => quantity(l.orderedQuantity, l.itemId),
    },

    {
      key: 'invoiced',
      label: 'Invoiced',
      width: '90px',
      render: (l) => quantity(l.invoicedQuantity, l.itemId),
    },
    {
      key: 'received',
      label: 'Received',
      width: '90px',
      render: (l) => quantity(l.receivedQuantity, l.itemId),
    },
    {
      key: 'extra',
      label: 'Extra',
      width: '80px',
      render: (l) => quantity(l.extraQuantity, l.itemId),
    },
    {
      key: 'damaged',
      label: 'Damaged',
      width: '90px',
      render: (l) => quantity(l.damagedQuantity, l.itemId),
    },
    {
      key: 'outstanding',
      label: 'Outstanding',
      width: '110px',
      render: (l) =>
        quantity(
          order.status === 'CANCELLED' || order.status === 'CLOSED'
            ? 0
            : Math.max(0, l.orderedQuantity - l.receivedQuantity),
          l.itemId,
        ),
    },
    {
      key: 'unitCost',
      label: 'Unit Cost',
      width: '130px',
      className: 'text-right pr-4',
      // The average invoiced: invoices for a line can be at different prices.
      render: (l) => (l.unitCost === null ? '—' : money(l.unitCost)),
    },
    {
      key: 'invoicedAmount',
      label: 'Invoiced Amount',
      width: '140px',
      className: 'text-right pr-4',
      render: (l) => money(l.invoicedValue),
    },
  ];

  const invoiceColumns: Column<PurchaseInvoice>[] = [
    {
      key: 'number',
      label: 'Invoice No.',
      width: 'minmax(130px, 1fr)',
      render: (i) => (
        <span className="font-mono text-sm font-medium text-gray-900">
          {i.number}
          {i.void && <span className="ml-2 text-xs font-semibold text-gray-400">Void</span>}
        </span>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      width: '110px',
      render: (i) => (
        <span className="text-sm font-semibold text-gray-500">{formatDate(i.date)}</span>
      ),
    },
    {
      key: 'dueDate',
      label: 'Due Date',
      width: '110px',
      render: (i) => (
        <span className="text-sm font-semibold text-gray-500">
          {i.dueDate ? formatDate(i.dueDate) : '—'}
        </span>
      ),
    },
    {
      key: 'items',
      label: 'Items',
      width: '80px',
      render: (i) => (
        <span className="text-sm font-semibold text-gray-500">{formatNumber(i.lines.length)}</span>
      ),
    },
    {
      key: 'notes',
      label: 'Notes',
      width: 'minmax(140px, 2fr)',
      render: (i) => <span className="truncate text-sm text-gray-600">{i.notes || '—'}</span>,
    },
    {
      key: 'recordedBy',
      label: 'Recorded By',
      width: 'minmax(120px, 1fr)',
      render: (i) => (
        <span className="truncate text-sm font-semibold text-gray-500">
          {userName(i.recordedBy)}
        </span>
      ),
    },
    {
      key: 'total',
      label: 'Amount',
      width: '140px',
      className: 'text-right pr-4',
      render: (i) => money(i.total),
    },
  ];

  const paymentColumns: Column<PurchaseOrderPayment>[] = [
    {
      key: 'date',
      label: 'Date',
      width: '110px',
      render: (p) => (
        <span className="text-sm font-semibold text-gray-500">{formatDate(p.date)}</span>
      ),
    },
    {
      key: 'method',
      label: 'Method',
      width: 'minmax(120px, 1fr)',
      render: (p) => (
        <span className="text-sm font-semibold text-gray-900">
          {PAYMENT_METHOD_LABEL[p.method]}
        </span>
      ),
    },
    {
      key: 'reference',
      label: 'Reference',
      width: 'minmax(120px, 1fr)',
      render: (p) => <span className="text-sm text-gray-600">{p.reference || '—'}</span>,
    },
    {
      key: 'notes',
      label: 'Notes',
      width: 'minmax(140px, 2fr)',
      render: (p) => <span className="truncate text-sm text-gray-600">{p.notes || '—'}</span>,
    },
    {
      key: 'recordedBy',
      label: 'Recorded By',
      width: 'minmax(120px, 1fr)',
      render: (p) => (
        <span className="truncate text-sm font-semibold text-gray-500">
          {userName(p.recordedBy)}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Amount',
      width: '140px',
      className: 'text-right pr-4',
      render: (p) => money(p.amount),
    },
  ];

  const rights = rightsFor(order);

  return (
    <>
      <div className={`${pageHeader} shrink-0 flex flex-col gap-3`}>
        <InventoryBreadcrumb
          root={{ label: 'Purchase Orders', href: `${base}/purchase-orders` }}
          current={order.reference}
          currentClassName="text-gray-700 font-medium font-mono"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold text-gray-900 font-mono">{order.reference}</h1>
            <Badge variant={variant} label={label} />
          </div>
          <div className="flex items-center gap-3">
            {rights.approve && canApproveOrder(order) && (
              <>
                <Button
                  size="xs"
                  onClick={approve}
                  isLoading={isApproving}
                  loadingText="Approving..."
                >
                  Approve
                </Button>
                <Button size="xs" variant="outline" onClick={() => setRejectOpen(true)}>
                  Reject
                </Button>
              </>
            )}
            {rights.create && canRecordInvoice(order) && (
              <Button size="xs" variant="outline" onClick={() => setInvoiceOpen(true)}>
                Record Invoice
              </Button>
            )}
            {rights.create && canReceive(order) && (
              <Button size="xs" variant="outline" onClick={() => setReceiveOpen(true)}>
                Receive Items
              </Button>
            )}
            {rights.create && canPay(order) && (
              <Button size="xs" onClick={() => setPayOpen(true)}>
                Make Payment
              </Button>
            )}
            {rights.create && canCloseOrder(order) && (
              <Button size="xs" variant="outline" onClick={() => setCloseOpen(true)}>
                Close Order
              </Button>
            )}
            {rights.create && canCancelOrder(order) && (
              <Button size="xs" variant="danger" onClick={() => setCancelOpen(true)}>
                Cancel Order
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className={`${pageContent} flex flex-col gap-6`}>
        <CollapsibleOverview title="Overview">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-5">
            <DetailField
              label="Supplier"
              value={
                <Link
                  href={link(`${base}/suppliers-customers/${order.supplierId}`, order.reference)}
                  className="text-brand hover:underline"
                >
                  {order.supplierName}
                </Link>
              }
            />
            <DetailField label="Warehouse" value={warehouseName} />
            <DetailField label="Order Date" value={formatDate(order.date)} />
            <DetailField
              label="Expected Delivery"
              value={order.expectedDate ? formatDate(order.expectedDate) : '—'}
            />
            <DetailField label="Payment Terms" value={order.paymentTerms || '—'} />
            <DetailField
              label="Invoiced"
              value={formatInventoryValue(purchaseOrderInvoiced(order))}
            />
            <DetailField
              label="Payable So Far"
              value={formatInventoryValue(purchaseOrderAmountOwed(order))}
            />
            <DetailField label="Amount Paid" value={formatInventoryValue(order.amountPaid)} />
            <DetailField
              label="Balance Due"
              value={formatInventoryValue(purchaseOrderBalance(order))}
            />
            {extraUnits > 0 && (
              <DetailField label="Free Extra Units" value={formatNumber(extraUnits)} />
            )}
            {damagedUnits > 0 && (
              <DetailField label="Damaged Units" value={formatNumber(damagedUnits)} />
            )}
            <DetailField label="Created By" value={userName(order.createdBy)} />
            {order.status === 'REJECTED' ? (
              <>
                <DetailField label="Rejected By" value={userName(order.rejectedBy)} />
                <DetailField label="Reason" value={order.rejectionReason || '—'} />
              </>
            ) : (
              <DetailField
                label="Approved By"
                value={
                  order.status === 'PENDING_APPROVAL'
                    ? 'Awaiting approval'
                    : userName(order.approvedBy)
                }
              />
            )}
            <DetailField label="Notes" value={order.notes || '—'} />
          </div>
        </CollapsibleOverview>

        <PurchaseOrderTimeline order={order} receipts={receipts} />

        <div className="flex flex-col gap-2">
          <TabBar
            tabs={[
              { key: 'items', label: 'Items' },
              { key: 'invoices', label: 'Invoices' },
              { key: 'receipts', label: 'Receipts' },
              { key: 'payments', label: 'Payments' },
            ]}
            activeTab={tab}
            onTabChange={setTab}
            className="px-0 [--tab-first-pl:0px]"
          />
          {tab === 'invoices' ? (
            <DataTable
              columns={invoiceColumns}
              data={order.invoices}
              emptyMessage="No invoices recorded on this order"
              currentPage={1}
              totalPages={0}
              onPageChange={() => {}}
              noInternalScroll
            />
          ) : tab === 'receipts' ? (
            <StockMovementsTable
              movements={receipts}
              showVariant
              showRecordedBy
              sourceLabel={order.reference}
            />
          ) : tab === 'payments' ? (
            <DataTable
              columns={paymentColumns}
              data={order.payments}
              emptyMessage="No payments made on this order"
              currentPage={1}
              totalPages={0}
              onPageChange={() => {}}
              noInternalScroll
            />
          ) : (
            <DataTable
              columns={lineColumns}
              data={order.lines}
              emptyMessage="No items on this order"
              currentPage={1}
              totalPages={0}
              onPageChange={() => {}}
              noInternalScroll
            />
          )}
        </div>
      </div>

      <SupplierPaymentPanel
        key={`pay-${order.id}-${payOpen}`}
        isOpen={payOpen}
        onClose={() => setPayOpen(false)}
        supplierId={order.supplierId}
        supplierName={order.supplierName}
        orders={[order]}
        initialSelectedIds={[order.id]}
        layout="popup"
      />
      <RecordInvoicePanel
        key={`invoice-${order.id}-${invoiceOpen}`}
        order={invoiceOpen ? order : null}
        onClose={() => setInvoiceOpen(false)}
      />
      <ReceivePurchaseOrderPanel
        key={`receive-${order.id}-${receiveOpen}`}
        order={receiveOpen ? order : null}
        onClose={() => setReceiveOpen(false)}
      />
      <ClosePurchaseOrderModal
        order={closeOpen ? order : null}
        onClose={() => setCloseOpen(false)}
      />
      <RejectPurchaseOrderModal
        order={rejectOpen ? order : null}
        onClose={() => setRejectOpen(false)}
      />
      <CancelPurchaseOrderModal
        order={cancelOpen ? order : null}
        onClose={() => setCancelOpen(false)}
      />
      {verificationModal}
    </>
  );
}
