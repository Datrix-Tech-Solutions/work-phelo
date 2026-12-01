import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { LockedDays } from '@/lib/timesheetLock';
import type {
  DonorClientDetails,
  NewProgramme,
  Programme,
  TimeEntryInput,
} from '@/types/timesheet';

/** A programme as the server sends it; money is null for those who may not see it. */
interface ApiProgramme {
  id: string;
  name: string;
  sourceProjectId: string | null;
  client: NonNullable<Programme['donor']> | null;
  managerId: string | null;
  memberIds: string[];
  startDate: string | null;
  endDate: string | null;
  budget: number | null;
  estimatedHours: number;
  memberRates: Record<string, number>;
  billing: { method: NonNullable<Programme['billing']>['method']; fixedFee: number | null };
  tracking: Programme['tracking'] | null;
  activities: { id: string; name: string; completedAt: string | null }[];
  isArchived: boolean;
  access: NonNullable<Programme['access']>;
}

type ApiClientDetails = DonorClientDetails & { clientId: string };

function toProgramme(p: ApiProgramme): Programme {
  const completed = p.activities.filter((a) => a.completedAt);
  return {
    id: p.id,
    name: p.name,
    sourceProjectId: p.sourceProjectId ?? undefined,
    donor: p.client ?? undefined,
    managerId: p.managerId ?? '',
    memberIds: p.memberIds,
    startDate: p.startDate ?? '',
    endDate: p.endDate ?? '',
    budget: p.budget ?? 0,
    estimatedHours: p.estimatedHours,
    memberRates: p.memberRates,
    billing: { method: p.billing.method, fixedFee: p.billing.fixedFee ?? undefined },
    tracking: p.tracking ?? undefined,
    activities: p.activities.map((a) => a.name),
    activityIds: Object.fromEntries(p.activities.map((a) => [a.name.toLowerCase(), a.id])),
    completedActivities: completed.map((a) => a.name),
    activityCompletedAt: Object.fromEntries(
      completed.map((a) => [a.name.toLowerCase(), a.completedAt as string]),
    ),
    archived: p.isArchived,
    access: p.access,
  };
}

/** The fields given, as the server takes them. Those left out aren't changed. */
function toPayload(changes: Partial<Programme>) {
  const { donor, managerId, startDate, endDate, memberRates, archived } = changes;
  return {
    name: changes.name,
    ...('donor' in changes ? { client: donor ?? null } : {}),
    ...(managerId === undefined ? {} : { managerId: managerId || null }),
    memberIds: changes.memberIds,
    ...(startDate === undefined ? {} : { startDate: startDate || null }),
    ...(endDate === undefined ? {} : { endDate: endDate || null }),
    budget: changes.budget,
    estimatedHours: changes.estimatedHours,
    billing: changes.billing,
    tracking: changes.tracking,
    isArchived: archived,
    // Only a new programme takes these; the others have their own requests.
    ...(memberRates
      ? {
          memberRates: Object.entries(memberRates).map(([employeeId, rate]) => ({
            employeeId,
            rate,
          })),
        }
      : {}),
  };
}

const BASE = '/hr/timesheet';
const NONE: Programme[] = [];

/** Time Sheet's records on the server, and the ways to change them. */
export function useTimeSheetRecords() {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const programmesKey = ['timesheet', tenantId, 'programmes'];
  const clientsKey = ['timesheet', tenantId, 'clients'];
  const entriesKey = ['timesheet', tenantId, 'entries'];
  const locksKey = ['timesheet', tenantId, 'locks'];

  const programmes = useQuery({
    enabled: !!tenantId,
    queryKey: programmesKey,
    queryFn: async () => {
      const res = await api.get<ApiProgramme[]>(`${BASE}/programmes`);
      return res.data.map(toProgramme);
    },
  });
  const clients = useQuery({
    enabled: !!tenantId,
    queryKey: clientsKey,
    queryFn: async () => {
      const res = await api.get<ApiClientDetails[]>(`${BASE}/clients`);
      return Object.fromEntries(res.data.map(({ clientId, ...details }) => [clientId, details]));
    },
  });

  const locks = useQuery({
    enabled: !!tenantId,
    queryKey: locksKey,
    queryFn: async () => (await api.get<LockedDays>(`${BASE}/locks`)).data,
  });

  /** Sends a change, then waits for the list to show it. */
  const send = async (key: string[], request: () => Promise<unknown>) => {
    await request();
    await queryClient.invalidateQueries({ queryKey: key });
  };
  const change = (request: () => Promise<unknown>) => send(programmesKey, request);
  const programmeUrl = (id: string) => `${BASE}/programmes/${id}`;
  const find = (id: string) => programmes.data?.find((p) => p.id === id);

  const saveClient = (clientId: string, details: Partial<DonorClientDetails>) =>
    send(clientsKey, () => api.put(`${BASE}/clients/${clientId}`, details));

  return {
    programmes: programmes.data ?? NONE,
    donorDetails: clients.data ?? ({} as Record<string, DonorClientDetails>),
    lockedDays: locks.data ?? ({} as LockedDays),
    isLoading: programmes.isLoading || clients.isLoading || locks.isLoading,

    /**
     * Saves a day of your own time, adding to it or taking the place of the entries in `replaces`.
     */
    saveEntries: async (
      date: string,
      rows: (Omit<TimeEntryInput, 'employeeId' | 'date'> & { id?: string })[],
      replaces: string[] = [],
    ) => {
      await send(entriesKey, () => api.put(`${BASE}/entries`, { date, entries: rows, replaces }));
      // Saving can add activities to a programme.
      await queryClient.invalidateQueries({ queryKey: programmesKey });
    },
    setDaysLocked: (employeeIds: string[], days: string[], locked: boolean) =>
      send(locksKey, () => api.put(`${BASE}/locks`, { employeeIds, days, locked })),

    addProgramme: ({ activities, ...programme }: NewProgramme) =>
      change(() =>
        api.post(`${BASE}/programmes`, {
          ...toPayload(programme),
          sourceProjectId: programme.sourceProjectId,
          activities,
        }),
      ),
    updateProgramme: (id: string, changes: Partial<Programme>) =>
      change(() => api.patch(programmeUrl(id), toPayload(changes))),
    setProgrammeSetup: (id: string, setup: Partial<Pick<Programme, 'billing' | 'tracking'>>) =>
      change(() => api.patch(programmeUrl(id), setup)),
    setMemberRate: (id: string, employeeId: string, rate: number) =>
      change(() => api.put(`${programmeUrl(id)}/members/${employeeId}/rate`, { rate })),
    /** Those the programme already lists aren't sent. */
    addActivities: async (id: string, names: string[]) => {
      const known = find(id)?.activityIds ?? {};
      const added = names.map((n) => n.trim()).filter((n) => n && !known[n.toLowerCase()]);
      if (!added.length) return;
      await change(() => api.post(`${programmeUrl(id)}/activities`, { names: added }));
    },
    setActivityDone: (id: string, name: string, completed: boolean) =>
      change(async () => {
        let activityId = find(id)?.activityIds?.[name.toLowerCase()];
        // One known only from the time logged against it is listed first.
        if (!activityId) {
          const res = await api.post<ApiProgramme>(`${programmeUrl(id)}/activities`, {
            names: [name],
          });
          activityId = toProgramme(res.data).activityIds?.[name.toLowerCase()];
        }
        await api.patch(`${programmeUrl(id)}/activities/${activityId}`, { completed });
      }),
    removeActivity: async (id: string, name: string) => {
      const activityId = find(id)?.activityIds?.[name.toLowerCase()];
      if (!activityId) return;
      await change(() => api.delete(`${programmeUrl(id)}/activities/${activityId}`));
    },
    /** Details left empty keep what was saved before. */
    saveDonorDetails: (clientId: string, details: DonorClientDetails) =>
      saveClient(clientId, Object.fromEntries(Object.entries(details).filter(([, v]) => v))),
    /** Replaces the given details, empty ones included. */
    updateDonorDetails: saveClient,
  };
}
