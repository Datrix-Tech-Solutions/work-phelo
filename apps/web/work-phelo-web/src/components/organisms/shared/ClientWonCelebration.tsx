'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Trophy, X } from 'lucide-react';
import { notificationKeys, useMarkRead, useUnreadCount } from '@/hooks/useNotifications';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { Notification } from '@/types/notification';

const CLIENT_WON_TYPE = 'MARKETING_CLIENT_WON';
/** Someone back from a long absence is not walked through every old win. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const VISIBLE_MS = 7000;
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

function onVisibilityChange(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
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
 * Celebrates each client the marketing team wins, above the floating button. It leaves on its own
 * after a few seconds; pointing at it keeps it there and offers a close button.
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

  const [hovered, setHovered] = useState(false);
  // A win that arrives while the tab is hidden waits to be seen.
  const tabHidden = useSyncExternalStore(
    onVisibilityChange,
    () => document.hidden,
    () => false,
  );

  const close = useCallback(() => {
    if (!winId) return;
    setHovered(false);
    setClosed((ids) => [...ids, winId]);
    markRead(winId);
  }, [winId, markRead]);

  useEffect(() => {
    if (!winId || hovered || tabHidden) return;
    const timer = window.setTimeout(close, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [winId, hovered, tabHidden, close]);

  if (!win) return null;

  return (
    // Keyed so the animation starts over for the next win.
    <div
      key={winId}
      role="status"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="client-won-card group fixed bottom-20 right-4 z-[200] w-80 overflow-hidden rounded-2xl border border-gray-200/70 bg-white/95 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.25)] backdrop-blur-md"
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
      <button
        type="button"
        aria-label="Close"
        onClick={close}
        // Shown on hover or keyboard focus, and always where there is no pointer to hover with.
        className="absolute right-2 top-2 z-10 rounded-full p-1 text-gray-400 opacity-0 transition hover:bg-gray-100 hover:text-gray-700 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <X size={14} />
      </button>
      <div className="flex items-center gap-3 py-4 pl-4 pr-9">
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
          <span className="self-end rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500">
            +{queue.length - 1}
          </span>
        )}
      </div>
    </div>
  );
}
