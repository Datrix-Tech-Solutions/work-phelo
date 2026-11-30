import { useAuthStore } from '@/store/auth.store';
import { EMPTY_TIMESHEET_DATA, useTimesheetStore } from '@/store/timesheet.store';
import type {
  DonorClientDetails,
  InvoiceInput,
  Programme,
  NewProgramme,
  TimeEntryInput,
} from '@/types/timesheet';

/** The signed-in company's time sheet records, and the ways to add to them. */
export function useTimesheetData() {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const data = useTimesheetStore((s) => s.tenants[tenantId]) ?? EMPTY_TIMESHEET_DATA;
  const addProgramme = useTimesheetStore((s) => s.addProgramme);
  const updateProgramme = useTimesheetStore((s) => s.updateProgramme);
  const saveDonorDetails = useTimesheetStore((s) => s.saveDonorDetails);
  const updateDonorDetails = useTimesheetStore((s) => s.updateDonorDetails);
  const addEntries = useTimesheetStore((s) => s.addEntries);
  const addInvoice = useTimesheetStore((s) => s.addInvoice);
  const replaceEntries = useTimesheetStore((s) => s.replaceEntries);
  const addActivities = useTimesheetStore((s) => s.addActivities);
  const setMemberRate = useTimesheetStore((s) => s.setMemberRate);
  const removeActivity = useTimesheetStore((s) => s.removeActivity);
  const setActivityDone = useTimesheetStore((s) => s.setActivityDone);
  const setProgrammeSetup = useTimesheetStore((s) => s.setProgrammeSetup);

  return {
    ...data,
    invoices: data.invoices ?? [],
    addInvoice: (invoice: InvoiceInput) => addInvoice(tenantId, invoice),
    addProgramme: (programme: NewProgramme) => addProgramme(tenantId, programme),
    updateProgramme: (programmeId: string, changes: Partial<Programme>) =>
      updateProgramme(tenantId, programmeId, changes),
    saveDonorDetails: (clientId: string, details: DonorClientDetails) =>
      saveDonorDetails(tenantId, clientId, details),
    replaceEntries: (replacedIds: string[], entries: (TimeEntryInput & { id?: string })[]) =>
      replaceEntries(tenantId, replacedIds, entries),
    updateDonorDetails: (clientId: string, changes: Partial<DonorClientDetails>) =>
      updateDonorDetails(tenantId, clientId, changes),
    addEntries: (entries: TimeEntryInput[]) => addEntries(tenantId, entries),
    setProgrammeSetup: (
      programmeId: string,
      setup: Partial<Pick<Programme, 'billing' | 'tracking'>>,
    ) => setProgrammeSetup(tenantId, programmeId, setup),
    setActivityDone: (programmeId: string, name: string, done: boolean) =>
      setActivityDone(tenantId, programmeId, name, done),
    removeActivity: (programmeId: string, name: string) =>
      removeActivity(tenantId, programmeId, name),
    setMemberRate: (programmeId: string, employeeId: string, rate: number) =>
      setMemberRate(tenantId, programmeId, employeeId, rate),
    addActivities: (programmeId: string, names: string[]) =>
      addActivities(tenantId, programmeId, names),
  };
}
