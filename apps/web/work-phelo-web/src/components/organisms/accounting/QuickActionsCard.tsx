'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeftRight, BookOpen, PiggyBank, Scale, UserPlus } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  QuickActionEntry,
  QuickActionTiles,
} from '@/components/molecules/marketing/QuickActionTiles';
import { Modal } from '@/components/organisms/shared/Modal';
import { useCashAccountOptions } from '@/hooks/accounting/useCashAccounts';
import { useAnyPermissionRules } from '@/hooks/hr/usePermission';
import { useLoadingRouter as useRouter } from '@/hooks/useLoadingRouter';

type Action = 'transaction' | 'journal' | 'entity' | 'budget' | 'reconcile';

/** Where each action goes, under the tenant's accounting module. */
const PATHS: Record<Exclude<Action, 'reconcile'>, string> = {
  // These two pages open their form when they arrive with ?new=1.
  transaction: 'transactions?new=1',
  journal: 'journalentry/new',
  entity: 'entities?new=1',
  budget: 'budget-forecast?new=1',
};

/** Picks the cash or bank account to reconcile. Mounted only while open, so the accounts are
 *  fetched when they are needed. */
function ReconcileAccountPicker({
  onClose,
  onContinue,
}: {
  onClose: () => void;
  onContinue: (cashAccountId: string) => void;
}) {
  const [cashAccountId, setCashAccountId] = useState('');
  const { options, isLoading, isError } = useCashAccountOptions();

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Reconcile"
      description="Choose the cash or bank account to reconcile."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!cashAccountId} onClick={() => onContinue(cashAccountId)}>
            Continue
          </Button>
        </>
      }
    >
      <SearchSelect
        label="Cash and Bank Account"
        placeholder={isLoading ? 'Loading accounts…' : 'Select an account'}
        options={options}
        value={cashAccountId}
        onChange={setCashAccountId}
        error={isError ? 'Unable to load the accounts' : undefined}
      />
    </Modal>
  );
}

/** The accounting dashboard's shortcuts: add a transaction, add a journal, create an entity,
 *  add a budget, reconcile a cash or bank account. */
export function QuickActionsCard({
  className,
  fillCell = false,
}: {
  className?: string;
  /** On wide screens, fill the grid cell instead of adding to its height. */
  fillCell?: boolean;
}) {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const router = useRouter();
  const [isPicking, setIsPicking] = useState(false);
  // Reconciling needs both: opening the account, and saving a reconciliation.
  const canViewCashAccounts = useAnyPermissionRules(['accounting.cash-accounts:VIEW']);
  const canManageReconciliations = useAnyPermissionRules(['accounting.bank-reconciliations:EDIT']);
  const canReconcile = canViewCashAccounts && canManageReconciliations;
  const canAddBudget = useAnyPermissionRules(['accounting.budgets:CREATE']);

  const entries = useMemo<QuickActionEntry<Action>[]>(
    () => [
      {
        key: 'transaction',
        label: 'Add Transaction',
        icon: ArrowLeftRight,
        color: '#2a78d6',
        allowed: true,
      },
      { key: 'journal', label: 'Add Journal', icon: BookOpen, color: '#1baf7a', allowed: true },
      { key: 'entity', label: 'Create Entity', icon: UserPlus, color: '#7c3aed', allowed: true },
      {
        key: 'budget',
        label: 'Add Budget',
        icon: PiggyBank,
        color: '#d4a017',
        allowed: canAddBudget,
      },
      {
        key: 'reconcile',
        label: 'Reconcile',
        icon: Scale,
        color: '#eb6834',
        allowed: canReconcile,
      },
    ],
    [canReconcile, canAddBudget],
  );

  return (
    <>
      <QuickActionTiles
        storageKey="accounting-quick-actions-usage"
        entries={entries}
        onSelect={(key) => {
          if (key === 'reconcile') setIsPicking(true);
          else router.push(`/${tenantSlug}/accounting/${PATHS[key]}`);
        }}
        className={className}
        fillCell={fillCell}
        columns={3}
      />

      {isPicking && (
        <ReconcileAccountPicker
          onClose={() => setIsPicking(false)}
          onContinue={(cashAccountId) => {
            setIsPicking(false);
            router.push(`/${tenantSlug}/accounting/cashandbank/${cashAccountId}`);
          }}
        />
      )}
    </>
  );
}
