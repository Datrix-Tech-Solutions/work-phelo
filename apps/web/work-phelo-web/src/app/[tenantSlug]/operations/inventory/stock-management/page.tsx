'use client';

import { useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { StockMovementsTable } from '@/components/organisms/inventory/StockMovementsTable';
import { StockMovementTypeModal } from '@/components/organisms/inventory/StockMovementTypeModal';
import { StockMovementPanel } from '@/components/organisms/inventory/StockMovementPanel';
import { pageHeader, pageContent } from '@/lib/layout';
import { useStockMovements, type StockMovementType } from '@/hooks/inventory/useStockMovements';
import {
  useStockMovementDrafts,
  type StockMovementDraft,
} from '@/hooks/inventory/useStockMovementDrafts';

const asMovementType = (value: string | null): StockMovementType | null =>
  value === 'STOCK_IN' || value === 'STOCK_OUT' || value === 'TRANSFER' || value === 'ADJUSTMENT'
    ? value
    : null;

function StockManagementInner() {
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const { canSomewhere } = useWarehouseAccess();
  const canRecord = ['stock-in', 'stock-out', 'transfers', 'adjustments'].some((area) =>
    canSomewhere(`${area}:CREATE`),
  );
  const router = useRouter();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  // A new transfer is a transfer order (approve, dispatch, receive), made on the Transfers page.
  const newTransfer = () => router.push(`/${tenantSlug}/operations/inventory/transfers?new=1`);
  // The dashboard's stock shortcuts arrive with ?type=STOCK_IN (or STOCK_OUT, TRANSFER, ADJUSTMENT).
  const searchParams = useSearchParams();
  const [movementType, setMovementType] = useState<StockMovementType | null>(() => {
    const type = asMovementType(searchParams.get('type'));
    return type === 'TRANSFER' ? null : type;
  });
  const wantsTransfer = searchParams.get('type') === 'TRANSFER';
  useEffect(() => {
    if (wantsTransfer) router.replace(`/${tenantSlug}/operations/inventory/transfers?new=1`);
  }, [wantsTransfer, router, tenantSlug]);
  // The dashboard's chart panels link here with ?filter= to start the table on one type.
  const [initialType] = useState<StockMovementType | ''>(
    () => asMovementType(searchParams.get('filter')) ?? '',
  );
  const { movements, isLoading } = useStockMovements();

  const { drafts, draftMovements } = useStockMovementDrafts();
  const [activeDraft, setActiveDraft] = useState<StockMovementDraft | null>(null);
  const closePanel = () => {
    setMovementType(null);
    setActiveDraft(null);
  };
  const openDraft = (id: string) => {
    const draft = drafts.find((d) => d.id === id);
    if (!draft) return;
    // A transfer draft saved before transfers became orders is started again as an order.
    if (draft.type === 'TRANSFER') {
      newTransfer();
      return;
    }
    setActiveDraft(draft);
    setMovementType(draft.type);
  };

  return (
    <>
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-semibold text-gray-900">Stock Management</h1>
      </div>

      <div className={`${pageContent} flex flex-col`}>
        <StockMovementsTable
          movements={[...draftMovements, ...movements]}
          isLoading={isLoading}
          onDraftClick={openDraft}
          typeFilter
          initialType={initialType}
          actionButton={
            canRecord
              ? { label: 'Record Movement', onClick: () => setTypePickerOpen(true) }
              : undefined
          }
        />
      </div>

      <StockMovementTypeModal
        isOpen={typePickerOpen}
        onClose={() => setTypePickerOpen(false)}
        onSelect={(t) => {
          setTypePickerOpen(false);
          if (t === 'TRANSFER') newTransfer();
          else setMovementType(t);
        }}
      />
      <StockMovementPanel
        key={`STOCK_IN-${activeDraft?.type === 'STOCK_IN' ? activeDraft.id : 'new'}`}
        type="STOCK_IN"
        isOpen={movementType === 'STOCK_IN'}
        onClose={closePanel}
        draft={activeDraft?.type === 'STOCK_IN' ? activeDraft : null}
      />
      <StockMovementPanel
        key={`STOCK_OUT-${activeDraft?.type === 'STOCK_OUT' ? activeDraft.id : 'new'}`}
        type="STOCK_OUT"
        isOpen={movementType === 'STOCK_OUT'}
        onClose={closePanel}
        draft={activeDraft?.type === 'STOCK_OUT' ? activeDraft : null}
      />
      <StockMovementPanel
        key={`ADJUSTMENT-${activeDraft?.type === 'ADJUSTMENT' ? activeDraft.id : 'new'}`}
        type="ADJUSTMENT"
        isOpen={movementType === 'ADJUSTMENT'}
        onClose={closePanel}
        draft={activeDraft?.type === 'ADJUSTMENT' ? activeDraft : null}
      />
    </>
  );
}

export default function StockManagementPage() {
  return (
    <Suspense>
      <StockManagementInner />
    </Suspense>
  );
}
