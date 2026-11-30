import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  DonorClientDetails,
  Invoice,
  InvoiceInput,
  Programme,
  NewProgramme,
  TimeEntry,
  TimeEntryInput,
} from '@/types/timesheet';

/** One company's time sheet records. */
export interface TimesheetData {
  programmes: Programme[];
  /** Keyed by the project management client's id. */
  donorDetails: Record<string, DonorClientDetails>;
  entries: TimeEntry[];
  /** Missing in data saved before there were invoices. */
  invoices?: Invoice[];
}

export const EMPTY_TIMESHEET_DATA: TimesheetData = {
  programmes: [],
  donorDetails: {},
  entries: [],
};

const NO_DETAILS: DonorClientDetails = {
  businessType: '',
  country: '',
  address: '',
  contactPerson: '',
  phone: '',
};

interface TimesheetStore {
  /** Keyed by tenant id, so companies used in the same browser stay apart. */
  tenants: Record<string, TimesheetData>;
  addProgramme: (tenantId: string, programme: NewProgramme) => void;
  updateProgramme: (tenantId: string, programmeId: string, changes: Partial<Programme>) => void;
  /** Fields left empty keep what was saved before. */
  saveDonorDetails: (tenantId: string, clientId: string, details: DonorClientDetails) => void;
  /** Replaces the given fields, empty ones included. */
  updateDonorDetails: (
    tenantId: string,
    clientId: string,
    changes: Partial<DonorClientDetails>,
  ) => void;
  addEntries: (tenantId: string, entries: TimeEntryInput[]) => void;
  addInvoice: (tenantId: string, invoice: InvoiceInput) => void;
  /**
   * Swaps the entries in `replacedIds` for `entries`. One with an id keeps its record; one without is
   * new; a replaced entry no longer among them is removed.
   */
  replaceEntries: (
    tenantId: string,
    replacedIds: string[],
    entries: (TimeEntryInput & { id?: string })[],
  ) => void;
  setProgrammeSetup: (
    tenantId: string,
    programmeId: string,
    setup: Partial<Pick<Programme, 'billing' | 'tracking'>>,
  ) => void;
  removeActivity: (tenantId: string, programmeId: string, name: string) => void;
  setActivityDone: (tenantId: string, programmeId: string, name: string, done: boolean) => void;
  /** A rate of 0 removes the member's own rate. */
  setMemberRate: (tenantId: string, programmeId: string, employeeId: string, rate: number) => void;
  /** Names already on the programme, whatever their case, are left out. */
  addActivities: (tenantId: string, programmeId: string, names: string[]) => void;
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Time Sheet's records, kept in this browser's local storage until the back-end holds them.
 */
export const useTimesheetStore = create<TimesheetStore>()(
  persist(
    (set) => {
      const update = (tenantId: string, change: (data: TimesheetData) => Partial<TimesheetData>) =>
        set(({ tenants }) => {
          const data = tenants[tenantId] ?? EMPTY_TIMESHEET_DATA;
          return { tenants: { ...tenants, [tenantId]: { ...data, ...change(data) } } };
        });

      return {
        tenants: {},
        addProgramme: (tenantId, programme) =>
          update(tenantId, (data) => ({
            programmes: [...data.programmes, { ...programme, id: newId() }],
          })),
        updateProgramme: (tenantId, programmeId, changes) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) =>
              p.id === programmeId ? { ...p, ...changes } : p,
            ),
          })),
        saveDonorDetails: (tenantId, clientId, details) =>
          update(tenantId, (data) => {
            const filled = Object.fromEntries(Object.entries(details).filter(([, v]) => v));
            return {
              donorDetails: {
                ...data.donorDetails,
                [clientId]: { ...details, ...data.donorDetails[clientId], ...filled },
              },
            };
          }),
        setActivityDone: (tenantId, programmeId, name, done) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) => {
              if (p.id !== programmeId) return p;
              const others = (p.completedActivities ?? []).filter(
                (a) => a.toLowerCase() !== name.toLowerCase(),
              );
              const key = name.toLowerCase();
              const times = Object.fromEntries(
                Object.entries(p.activityCompletedAt ?? {}).filter(([k]) => k !== key),
              );
              return {
                ...p,
                completedActivities: done ? [...others, name] : others,
                activityCompletedAt: done ? { ...times, [key]: new Date().toISOString() } : times,
              };
            }),
          })),
        updateDonorDetails: (tenantId, clientId, changes) =>
          update(tenantId, (data) => ({
            donorDetails: {
              ...data.donorDetails,
              [clientId]: { ...NO_DETAILS, ...data.donorDetails[clientId], ...changes },
            },
          })),
        removeActivity: (tenantId, programmeId, name) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) =>
              p.id === programmeId
                ? {
                    ...p,
                    activities: (p.activities ?? []).filter(
                      (a) => a.toLowerCase() !== name.toLowerCase(),
                    ),
                    completedActivities: (p.completedActivities ?? []).filter(
                      (a) => a.toLowerCase() !== name.toLowerCase(),
                    ),
                  }
                : p,
            ),
          })),
        setProgrammeSetup: (tenantId, programmeId, setup) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) => (p.id === programmeId ? { ...p, ...setup } : p)),
          })),
        setMemberRate: (tenantId, programmeId, employeeId, rate) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) => {
              if (p.id !== programmeId) return p;
              const others = Object.fromEntries(
                Object.entries(p.memberRates ?? {}).filter(([id]) => id !== employeeId),
              );
              return { ...p, memberRates: rate > 0 ? { ...others, [employeeId]: rate } : others };
            }),
          })),
        addActivities: (tenantId, programmeId, names) =>
          update(tenantId, (data) => ({
            programmes: data.programmes.map((p) => {
              if (p.id !== programmeId) return p;
              const known = new Set((p.activities ?? []).map((a) => a.toLowerCase()));
              const added: string[] = [];
              for (const name of names.map((n) => n.trim()).filter(Boolean)) {
                if (known.has(name.toLowerCase())) continue;
                known.add(name.toLowerCase());
                added.push(name);
              }
              return added.length ? { ...p, activities: [...(p.activities ?? []), ...added] } : p;
            }),
          })),
        addInvoice: (tenantId, invoice) =>
          update(tenantId, (data) => ({
            invoices: [
              ...(data.invoices ?? []),
              { ...invoice, id: newId(), createdAt: new Date().toISOString() },
            ],
          })),
        replaceEntries: (tenantId, replacedIds, entries) =>
          update(tenantId, (data) => {
            const before = new Map(data.entries.map((e) => [e.id, e]));
            const now = new Date().toISOString();
            return {
              entries: [
                ...data.entries.filter((e) => !replacedIds.includes(e.id)),
                ...entries.map((e) => {
                  const saved = e.id ? before.get(e.id) : undefined;
                  return saved
                    ? { ...saved, ...e, id: saved.id }
                    : { ...e, id: newId(), createdAt: now };
                }),
              ],
            };
          }),
        addEntries: (tenantId, entries) =>
          update(tenantId, (data) => ({
            entries: [
              ...data.entries,
              ...entries.map((e) => ({ ...e, id: newId(), createdAt: new Date().toISOString() })),
            ],
          })),
      };
    },
    { name: 'timesheet-store' },
  ),
);
