'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { loadOwnLeaveBalance } from '@/lib/ai/ownLeaveBalance.mjs';
import { useAuthStore } from '@/store/auth.store';
import type { User } from '@/types/auth';

type Result = Awaited<ReturnType<typeof loadOwnLeaveBalance>>;

export function OwnLeaveBalanceCard() {
  const user = useAuthStore((state) => state.user);
  const active = useRef<AbortController | null>(null);
  const [entry, setEntry] = useState<{ user: User; result?: Result } | null>(null);
  useEffect(() => {
    const clear = () => {
      active.current?.abort();
      active.current = null;
      setEntry(null);
    };
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      active.current?.abort();
      active.current = null;
    };
  }, [user]);
  if (entry && entry.user !== user) setEntry(null);
  if (!user) return null;
  const current = entry?.user === user ? entry : null;

  const show = async () => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setEntry({ user });
    const deadline = setTimeout(() => {
      request.abort();
      if (active.current === request && useAuthStore.getState().user === user)
        setEntry({ user, result: null });
    }, 7_000);
    try {
      const result = await loadOwnLeaveBalance(request.signal);
      if (!request.signal.aborted && useAuthStore.getState().user === user)
        setEntry({ user, result });
    } finally {
      clearTimeout(deadline);
    }
  };

  return (
    <div className="border-b border-gray-100 p-3 text-sm">
      <Button
        size="xs"
        variant="secondary"
        onClick={() => void show()}
        disabled={!!current && current.result === undefined}
      >
        Show my annual leave balance
      </Button>
      {current && (
        <div className="mt-2 flex items-center justify-between gap-2">
          <p role="status" className="text-gray-700">
            {current.result === undefined
              ? 'Checking your leave balance…'
              : current.result
                ? `Annual leave available for ${current.result.year}: ${current.result.availableDays} ${current.result.availableDays === 1 ? 'day' : 'days'} as of ${current.result.asOf.slice(0, 10)} UTC.`
                : 'Your annual leave balance is unavailable.'}
          </p>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              active.current?.abort();
              active.current = null;
              setEntry(null);
            }}
          >
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}
