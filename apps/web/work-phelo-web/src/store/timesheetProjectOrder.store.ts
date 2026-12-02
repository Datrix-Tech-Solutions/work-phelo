import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ProjectOrderState {
  /** Each person's own order of projects in the Add Time form, by tenant and employee id. */
  orders: Record<string, string[]>;
  setOrder: (key: string, programmeIds: string[]) => void;
}

/** Kept in the browser, like the goals. */
export const useTimesheetProjectOrderStore = create<ProjectOrderState>()(
  persist(
    (set) => ({
      orders: {},
      setOrder: (key, programmeIds) =>
        set((s) => ({ orders: { ...s.orders, [key]: programmeIds } })),
    }),
    { name: 'timesheet-project-order' },
  ),
);
