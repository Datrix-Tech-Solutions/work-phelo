'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@/components/atoms/Button';
import { Modal } from '@/components/organisms/shared/Modal';
import { useAccountingAccess } from '@/hooks/accounting/useAccountingAccess';
import { useTaxObligations } from '@/hooks/accounting/useTaxTypes';
import { formatDate } from '@/lib/formatters';
import { describeDaysUntil } from '@/lib/reminder-dates';
import { useAuthStore } from '@/store/auth.store';

/** Remembers that the pop-up was closed, until the next sign-in. */
const SEEN_KEY = 'wp_tax_reminder_seen';

/** Tells whoever can pay taxes what is coming due, once each time they log in. */
export function TaxReminderPopup() {
  const user = useAuthStore((s) => s.user);
  const pathname = usePathname();
  const router = useRouter();
  const { can } = useAccountingAccess();
  const onLoginPage = pathname.endsWith('/login');
  const canPay = !!user && !!user.moduleConfig?.accounting && can('accounting.transactions:CREATE');
  const { data: taxes = [] } = useTaxObligations({ enabled: canPay && !onLoginPage });
  // Only there to redraw once the pop-up is closed; what was seen is kept in session storage.
  const [, setCloseCount] = useState(0);

  // Reaching a login page starts a new sign-in, however the last one ended.
  useEffect(() => {
    if (!onLoginPage) return;
    sessionStorage.removeItem(SEEN_KEY);
  }, [onLoginPage]);

  const seen = typeof window !== 'undefined' && sessionStorage.getItem(SEEN_KEY) === user?.id;
  const isOpen = canPay && !onLoginPage && !seen && taxes.length > 0;

  const close = () => {
    if (user) sessionStorage.setItem(SEEN_KEY, user.id);
    setCloseCount((count) => count + 1);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Tax payments due"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={close}>
            Dismiss
          </Button>
          <Button
            onClick={() => {
              close();
              router.push(`/${user?.tenantSlug}/accounting/transactions`);
            }}
          >
            Go to transactions
          </Button>
        </div>
      }
    >
      <ul className="divide-y divide-gray-100">
        {taxes.map((tax) => (
          <li key={tax.taxTypeId} className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="text-sm font-medium text-gray-900">{tax.name}</p>
              <p className="text-xs text-gray-500">
                Due {formatDate(tax.dueDate)} · {describeDaysUntil(tax.daysUntil)}
              </p>
            </div>
            <p className="whitespace-nowrap text-sm font-semibold text-gray-900">
              {tax.currency}{' '}
              {Number(tax.amountOutstanding).toLocaleString('en-GB', {
                minimumFractionDigits: 2,
              })}
            </p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
