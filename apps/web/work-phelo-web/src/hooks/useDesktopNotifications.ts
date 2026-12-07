import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { notificationKeys, useMarkRead } from './useNotifications';
import type { Notification } from '@/types/notification';

// Android browsers expose `Notification` but throw when it is constructed without a
// service worker, so they are treated as unsupported.
function isSupported() {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    !/Android/i.test(navigator.userAgent)
  );
}

export function desktopAlertsAllowed() {
  return isSupported() && window.Notification.permission === 'granted';
}

/** The browser's permission for pop-ups; `request` must be called from a click. */
export function useDesktopAlertPermission() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    isSupported() ? window.Notification.permission : 'unsupported',
  );
  const request = async () => setPermission(await window.Notification.requestPermission());
  return { permission, request };
}

// Newest notification already accounted for. Kept outside the hook so that moving between
// modules, which remounts the top bar, does not reset it.
let seen: { userId: string; latest: number } | null = null;

/**
 * Pops up a system notification, title only, for each one that arrives while the app is
 * not the window in use.
 */
export function useDesktopNotifications(
  userId: string | undefined,
  unreadCount: number | undefined,
  onOpen: (link: string) => void,
) {
  const qc = useQueryClient();
  const { mutate: markRead } = useMarkRead();
  const onOpenRef = useRef(onOpen);

  useEffect(() => {
    onOpenRef.current = onOpen;
  });

  useEffect(() => {
    if (!userId || unreadCount === undefined || !isSupported()) return;

    const check = async () => {
      const recent = await qc.fetchQuery({
        queryKey: notificationKeys.recent(),
        queryFn: () => api.get<Notification[]>('/notification/in-app').then((r) => r.data),
        staleTime: 0,
      });
      const previous = seen?.userId === userId ? seen.latest : null;
      const latest = recent.reduce(
        (max, n) => Math.max(max, new Date(n.createdAt).getTime()),
        previous ?? 0,
      );
      seen = { userId, latest };

      // The first look only records what is already there.
      if (previous === null || !desktopAlertsAllowed() || document.hasFocus()) return;

      for (const n of recent) {
        if (n.isRead || new Date(n.createdAt).getTime() <= previous) continue;
        // The tag stops several open tabs from stacking the same pop-up.
        const popup = new window.Notification(n.title, { tag: n.id });
        popup.onclick = () => {
          window.focus();
          markRead(n.id);
          if (n.link) onOpenRef.current(n.link);
          popup.close();
        };
      }
    };

    // A failed check is retried at the next change in the unread count.
    check().catch(() => {});
  }, [userId, unreadCount, qc, markRead]);
}
