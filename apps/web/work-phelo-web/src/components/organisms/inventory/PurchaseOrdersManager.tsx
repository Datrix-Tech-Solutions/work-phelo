'use client';

import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { useCrumbs } from '@/hooks/inventory/useCrumbs';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CancelPurchaseOrderModal } from '@/components/organisms/inventory/CancelPurchaseOrderModal';
import { ClosePurchaseOrderModal } from '@/components/organisms/inventory/ClosePurchaseOrderModal';
import { PurchaseOrdersTable } from '@/components/organisms/inventory/PurchaseOrdersTable';
import { RecordInvoicePanel } from '@/components/organisms/inventory/RecordInvoicePanel';
import { ReceivePurchaseOrderPanel } from '@/components/organisms/inventory/ReceivePurchaseOrderPanel';
import { RejectPurchaseOrderModal } from '@/components/organisms/inventory/RejectPurchaseOrderModal';
import { usePurchaseOrders, type PurchaseOrder } from '@/hooks/inventory/usePurchaseOrders';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

interface PurchaseOrdersManagerProps {
  /** Name of the page this table sits on, so the page it opens can link back to it. */
  sourceLabel?: string;
  /** The orders to list; the Purchase Orders page passes all of them, a supplier's page its own. */
  purchaseOrders: PurchaseOrder[];
  isLoading?: boolean;
  actionButton?: { label: string; onClick: () => void };
  hideSupplier?: boolean;
}

/**
 * A purchase orders table with its Receive Items form and Cancel Order confirmation. Selecting a
 * row opens that order's details page.
 */
export function PurchaseOrdersManager({
  purchaseOrders,
  sourceLabel,
  isLoading,
  actionButton,
  hideSupplier,
}: PurchaseOrdersManagerProps) {
  const router = useRouter();
  const { link } = useCrumbs();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const [receiveId, setReceiveId] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseOrder | null>(null);
  const [closeTarget, setCloseTarget] = useState<PurchaseOrder | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PurchaseOrder | null>(null);
  const toast = useToast();
  const { approvePurchaseOrder } = usePurchaseOrders();
  const { verifyThen, verificationModal } = useApprovalVerification();
  const approve = (order: PurchaseOrder) =>
    verifyThen({
      path: `/purchase-orders/${order.id}`,
      subject: order.reference,
      approve: async (proof) => {
        await approvePurchaseOrder(order.id, proof);
        toast.success('Purchase order approved');
      },
      onFailed: (err) => toast.error(extractError(err, 'Could not approve the order')),
    });
  const invoiceTarget = purchaseOrders.find((o) => o.id === invoiceId) ?? null;
  const receiveTarget = purchaseOrders.find((o) => o.id === receiveId) ?? null;

  return (
    <>
      <PurchaseOrdersTable
        purchaseOrders={purchaseOrders}
        isLoading={isLoading}
        actionButton={actionButton}
        hideSupplier={hideSupplier}
        onReceive={(o) => setReceiveId(o.id)}
        onRecordInvoice={(o) => setInvoiceId(o.id)}
        onCancel={setCancelTarget}
        onCloseOrder={setCloseTarget}
        onApprove={approve}
        onReject={setRejectTarget}
        onRowClick={(o) => {
          const href = `/${tenantSlug}/operations/inventory/purchase-orders/${o.id}`;
          router.push(sourceLabel ? link(href, sourceLabel) : href);
        }}
      />
      <RecordInvoicePanel
        key={`invoice-${invoiceTarget?.id ?? 'none'}`}
        order={invoiceTarget}
        onClose={() => setInvoiceId(null)}
      />
      <ReceivePurchaseOrderPanel
        key={`receive-${receiveTarget?.id ?? 'none'}`}
        order={receiveTarget}
        onClose={() => setReceiveId(null)}
      />
      <ClosePurchaseOrderModal order={closeTarget} onClose={() => setCloseTarget(null)} />
      <RejectPurchaseOrderModal order={rejectTarget} onClose={() => setRejectTarget(null)} />
      <CancelPurchaseOrderModal order={cancelTarget} onClose={() => setCancelTarget(null)} />
      {verificationModal}
    </>
  );
}
