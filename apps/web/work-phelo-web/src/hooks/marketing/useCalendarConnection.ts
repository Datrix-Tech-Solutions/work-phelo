import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CalendarConnection, CalendarProvider, CalendarStatus } from '@/types/marketing';

const ENDPOINT = '/marketing/calendar';
const CALENDAR_KEY = ['marketing', 'calendar'] as const;

export const CALENDAR_PROVIDER_NAMES: Record<CalendarProvider, string> = {
  GOOGLE: 'Gmail (Google Calendar)',
  MICROSOFT: 'Outlook',
};

export function useCalendarStatus(enabled = true) {
  return useQuery({
    queryKey: CALENDAR_KEY,
    queryFn: async () => (await api.get<CalendarStatus>(`${ENDPOINT}/connection`)).data,
    enabled,
  });
}

/** Returns the provider's sign-in address to send the browser to. */
export function useStartCalendarConnection() {
  return useMutation({
    mutationFn: async (provider: CalendarProvider) =>
      (await api.post<{ url: string }>(`${ENDPOINT}/connect/start`, { provider })).data,
  });
}

export function useCompleteCalendarConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { code: string; state: string }) =>
      (await api.post<CalendarConnection>(`${ENDPOINT}/connect/complete`, payload)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CALENDAR_KEY }),
  });
}

export function useDisconnectCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.delete(`${ENDPOINT}/connection`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CALENDAR_KEY }),
  });
}

export interface CalendarSyncResult {
  synced: number;
  removed: number;
  failed: number;
}

export function useSyncCalendar() {
  return useMutation({
    mutationFn: async () => (await api.post<CalendarSyncResult>(`${ENDPOINT}/sync`)).data,
  });
}
