import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { TimeGoals } from '@/types/timesheet';

interface TimesheetGoalsState {
  /** Each person's own goals, by employee id. */
  goals: Record<string, TimeGoals>;
  setGoals: (employeeId: string, goals: TimeGoals) => void;
}

/** Kept in the browser until the goals have a back-end. */
export const useTimesheetGoalsStore = create<TimesheetGoalsState>()(
  persist(
    (set) => ({
      goals: {},
      setGoals: (employeeId, goals) => set((s) => ({ goals: { ...s.goals, [employeeId]: goals } })),
    }),
    { name: 'timesheet-goals' },
  ),
);
