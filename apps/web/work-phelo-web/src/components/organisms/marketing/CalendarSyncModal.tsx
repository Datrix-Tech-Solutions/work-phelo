'use client';

import { Button } from '@/components/atoms/Button';
import { Modal } from '@/components/organisms/shared/Modal';
import {
  CALENDAR_PROVIDER_NAMES,
  useCalendarStatus,
  useDisconnectCalendar,
  useStartCalendarConnection,
  useSyncCalendar,
} from '@/hooks/marketing/useCalendarConnection';
import { useToast } from '@/hooks/useToast';
import { CALENDAR_RETURN_KEY } from '@/lib/calendarReturn';
import { extractError } from '@/lib/extractError';
import type { CalendarProvider } from '@/types/marketing';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

/** Connect or disconnect the signed-in user's own calendar. */
export function CalendarSyncModal({ isOpen, onClose }: Props) {
  const toast = useToast();
  const { data, isLoading, isError } = useCalendarStatus(isOpen);
  const start = useStartCalendarConnection();
  const disconnect = useDisconnectCalendar();
  const sync = useSyncCalendar();
  const connection = data?.connection;

  function handleSync() {
    sync.mutate(undefined, {
      onSuccess: ({ synced, removed, failed }) => {
        const summary = `${synced} added or updated, ${removed} removed`;
        if (failed) toast.error(`${summary}, ${failed} failed. Try again.`);
        else toast.success(summary);
      },
      onError: (error) => toast.error(extractError(error, 'Could not sync your calendar')),
    });
  }

  function connect(provider: CalendarProvider) {
    start.mutate(provider, {
      onSuccess: ({ url }) => {
        sessionStorage.setItem(CALENDAR_RETURN_KEY, window.location.pathname);
        window.location.assign(url);
      },
      onError: (error) => toast.error(extractError(error, 'Could not start the connection')),
    });
  }

  function handleDisconnect() {
    disconnect.mutate(undefined, {
      onSuccess: () => toast.success('Calendar disconnected'),
      onError: (error) => toast.error(extractError(error, 'Could not disconnect')),
    });
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Calendar sync"
      description="Connect your own calendar for your appointments."
    >
      {isLoading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : isError || !data ? (
        <p className="text-sm text-red-600">Your calendar connection could not be loaded.</p>
      ) : connection ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-gray-700">
            Connected to {CALENDAR_PROVIDER_NAMES[connection.provider]}
            {connection.accountEmail ? ` as ${connection.accountEmail}` : ''}.
          </p>
          <p className="text-sm text-gray-500">
            {connection.provider === 'MICROSOFT'
              ? 'New and changed appointments are copied to your calendar. Use Sync now to catch up.'
              : 'Appointments are not copied to Gmail yet. That is coming next.'}
          </p>
          <div className="flex gap-2">
            {connection.provider === 'MICROSOFT' && (
              <Button size="sm" onClick={handleSync} isLoading={sync.isPending}>
                Sync now
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              onClick={handleDisconnect}
              isLoading={disconnect.isPending}
            >
              Disconnect
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {(['MICROSOFT', 'GOOGLE'] as const).map((provider) => (
            <Button
              key={provider}
              variant="secondary"
              onClick={() => connect(provider)}
              disabled={!data.providers[provider] || start.isPending}
            >
              Connect {CALENDAR_PROVIDER_NAMES[provider]}
              {data.providers[provider] ? '' : ' (not set up)'}
            </Button>
          ))}
        </div>
      )}
    </Modal>
  );
}
