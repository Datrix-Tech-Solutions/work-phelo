'use client';

import { Button } from '@/components/atoms/Button';
import { GoogleLogo, MicrosoftLogo } from '@/components/atoms/ProviderLogos';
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

const PROVIDER_TILES = [
  { provider: 'MICROSOFT', label: 'Outlook', Logo: MicrosoftLogo },
  { provider: 'GOOGLE', label: 'Gmail', Logo: GoogleLogo },
] as const;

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
            New and changed appointments are copied to your calendar. Use Sync now to catch up.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleSync} isLoading={sync.isPending}>
              Sync now
            </Button>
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
        <div>
          <div className="flex justify-center gap-2">
            {PROVIDER_TILES.map(({ provider, label, Logo }) => {
              const available = data.providers[provider];
              return (
                <button
                  key={provider}
                  type="button"
                  onClick={() => connect(provider)}
                  disabled={!available || start.isPending}
                  className="size-24 flex flex-col items-center justify-center gap-1.5 rounded-input border border-gray-200 bg-gray-50 p-2 text-xs font-medium text-gray-800 shadow-sm transition hover:border-(--module-btn-bg,var(--color-brand)) hover:bg-white hover:shadow-md active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-gray-200 disabled:hover:bg-gray-50 disabled:hover:shadow-sm"
                >
                  <Logo size={24} />
                  <span>{label}</span>
                  {!available && (
                    <span className="text-[10px] font-normal leading-none text-gray-500">
                      Not set up
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {data.setupIssues && (
            <ul className="mt-3 flex flex-col gap-1 text-xs text-gray-500">
              {PROVIDER_TILES.filter(({ provider }) => data.setupIssues?.[provider].length).map(
                ({ provider, label }) => (
                  <li key={provider}>
                    <span className="font-medium text-gray-700">{label}</span> is missing:{' '}
                    {data.setupIssues?.[provider].join(', ')}
                  </li>
                ),
              )}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
