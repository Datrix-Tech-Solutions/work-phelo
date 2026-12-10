'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { notificationKeys, useMarkRead, useUnreadCount } from '@/hooks/useNotifications';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { Notification } from '@/types/notification';

const CLIENT_WON_TYPE = 'MARKETING_CLIENT_WON';
/** Someone back from a long absence is not walked through every old win. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CONFETTI_COLORS = ['#2a78d6', '#eb6834', '#8b5cf6', '#16a34a', '#f59e0b', '#ec4899'];

// Fixed spread rather than Math.random, so rendering stays pure.
const CONFETTI = Array.from({ length: 40 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 20) / 10,
  duration: 1 + ((i * 7) % 18) / 25,
  drift: ((i * 29) % 60) - 30,
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
}));

interface ClientWin {
  notificationId: string;
  companyName: string;
  wonByName: string;
  /** The tenant's own name for its 100% pipeline stage. */
  stageName: string;
}

function toWin(n: Notification): ClientWin {
  return {
    notificationId: n.id,
    companyName: n.metadata?.companyName ?? n.title,
    wonByName: n.metadata?.wonByName ?? '',
    stageName: n.metadata?.stageName ?? 'Client won',
  };
}

/** Unread wins waiting to be shown, oldest first. */
function usePendingWins() {
  const userId = useAuthStore((s) => s.user?.id);
  const { data: unread } = useUnreadCount({ enabled: !!userId });
  const { data } = useQuery({
    // The unread count is already polled; the list is only read again when it changes.
    queryKey: [...notificationKeys.all, 'client-wins', userId, unread?.count],
    queryFn: async () => {
      const { data: recent } = await api.get<Notification[]>('/notification/in-app');
      const oldest = Date.now() - MAX_AGE_MS;
      return recent
        .filter(
          (n) =>
            n.type === CLIENT_WON_TYPE && !n.isRead && new Date(n.createdAt).getTime() >= oldest,
        )
        .reverse()
        .map(toWin);
    },
    enabled: !!userId && !!unread?.count,
    placeholderData: keepPreviousData,
  });
  return userId && unread?.count ? (data ?? []) : [];
}

/**
 * Celebrates each client the marketing team wins, above the floating button. Any click dismisses it.
 * Mounted once for the app.
 */
export function ClientWonCelebration() {
  const pending = usePendingWins();
  const { mutate: markRead } = useMarkRead();
  // Closed here already, so it cannot reappear while the read state is still being saved.
  const [closed, setClosed] = useState<string[]>([]);

  const queue = pending.filter((w) => !closed.includes(w.notificationId));
  const win = queue[0];
  const winId = win?.notificationId;

  const close = () => {
    if (!winId) return;
    setClosed((ids) => [...ids, winId]);
    markRead(winId);
  };

  useEffect(() => {
    if (!win) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    // The press is not swallowed: whatever the user was clicking still gets it.
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', onKey);
    };
  });

  if (!win) return null;

  return (
    // Keyed so the animation starts over for the next win.
    <div
      key={winId}
      role="status"
      className="client-won-card fixed bottom-20 right-4 z-[200] w-80 overflow-hidden rounded-2xl border border-gray-200/70 bg-white/95 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.25)] backdrop-blur-md"
    >
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        {CONFETTI.map((c, i) => (
          <span
            key={i}
            className="client-won-confetti"
            style={
              {
                left: `${c.left}%`,
                backgroundColor: c.color,
                animationDelay: `${c.delay}s`,
                animationDuration: `${c.duration}s`,
                '--drift': `${c.drift}px`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div className="flex items-center gap-3 p-4">
        <div className="client-won-trophy flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-amber-300 to-orange-500 text-white shadow-sm">
          <Trophy size={22} strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-600">
            {win.stageName}
          </p>
          <h2 className="text-base font-semibold leading-snug text-gray-900 break-words">
            {win.companyName}
          </h2>
          {win.wonByName && (
            <p className="truncate text-xs text-gray-500">
              Won by <span className="font-medium text-gray-700">{win.wonByName}</span>
            </p>
          )}
        </div>
        {queue.length > 1 && (
          <span className="self-start rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500">
            +{queue.length - 1}
          </span>
        )}
      </div>
    </div>
  );
}
