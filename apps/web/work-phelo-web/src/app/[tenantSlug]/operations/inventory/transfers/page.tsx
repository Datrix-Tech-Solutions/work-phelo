'use client';

import { useWarehouseAccess } from '@/hooks/inventory/useWarehouseAccess';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { TransferOrderPanel } from '@/components/organisms/inventory/TransferOrderPanel';
import { TransfersManager } from '@/components/organisms/inventory/TransfersManager';
import { useTransfers } from '@/hooks/inventory/useTransfers';
import { pageContent, pageHeader } from '@/lib/layout';

function TransfersInner() {
  const { transfers, isLoading } = useTransfers();
  // The dashboard's "Transfer Stock" shortcut arrives with ?new=1.
  const [formOpen, setFormOpen] = useState(useSearchParams().get('new') === '1');
  const { canSomewhere } = useWarehouseAccess();

  return (
    <>
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-semibold text-gray-900">Transfers</h1>
      </div>

      <div className={`${pageContent} flex flex-col`}>
        <TransfersManager
          transfers={transfers}
          isLoading={isLoading}
          actionButton={
            canSomewhere('transfers:CREATE')
              ? { label: 'New Transfer', onClick: () => setFormOpen(true) }
              : undefined
          }
        />
      </div>

      <TransferOrderPanel isOpen={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}

export default function TransfersPage() {
  return (
    <Suspense>
      <TransfersInner />
    </Suspense>
  );
}
