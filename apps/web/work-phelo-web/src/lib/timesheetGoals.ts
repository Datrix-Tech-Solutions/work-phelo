import { addDays } from '@/components/molecules/hr/scheduling/WeekSelector';
import { formatWorked, toDateKey, toMinutes, workedMinutes } from '@/lib/timesheetTime';
import type { TimeEntry, TimeGoals } from '@/types/timesheet';

/** Monday to Friday, 8 to 5, with no goal set. */
export const DEFAULT_GOALS: TimeGoals = {
  dailyHours: 0,
  weeklyHours: 0,
  workDays: [1, 2, 3, 4, 5],
  dayStart: '08:00',
  dayEnd: '17:00',
};

export type GoalState = 'exceeded' | 'reached' | 'onTrack' | 'behind' | 'offTrack' | 'dayOff';

export interface GoalStatus {
  state: GoalState;
  /** The share of the goal logged, in percent. */
  percent: number;
  /** For example "18h of 40h". */
  summary: string;
  /** What it takes to get there, or how far past it you are. */
  advice: string;
}

const worked = (minutes: number) => (minutes > 0 ? formatWorked(Math.round(minutes)) : '0h');

/** How much of today's working hours has passed, from 0 to 1. */
function dayPassed({ dayStart, dayEnd }: TimeGoals, now: Date): number {
  const length = toMinutes(dayEnd) - toMinutes(dayStart);
  const since = now.getHours() * 60 + now.getMinutes() - toMinutes(dayStart);
  return Math.min(1, Math.max(0, since / length));
}

interface Pace {
  logged: number;
  goal: number;
  /** What should be logged by now. */
  expected: number;
  /** The working minutes left in the day or week. */
  timeLeft: number;
}

/** Where logged time stands against a goal, and the words for what is still needed. */
function status(
  { logged, goal, expected, timeLeft }: Pace,
  needed: (remaining: number) => string,
): GoalStatus {
  const base = {
    percent: Math.round((logged / goal) * 100),
    summary: `${worked(logged)} of ${worked(goal)}`,
  };
  if (logged > goal) {
    return { ...base, state: 'exceeded', advice: `${worked(logged - goal)} over your goal` };
  }
  if (logged === goal) return { ...base, state: 'reached', advice: 'Goal met' };
  const remaining = goal - logged;
  // Only once the working time is over, as time may be logged after it is worked.
  if (timeLeft <= 0) {
    return { ...base, state: 'offTrack', advice: `${worked(remaining)} short` };
  }
  const behind = Math.floor(expected) - logged;
  return behind > 0
    ? { ...base, state: 'behind', advice: `${worked(behind)} behind · ${needed(remaining)}` }
    : { ...base, state: 'onTrack', advice: needed(remaining) };
}

/** Today against the daily goal, paced over the working hours. Null when it isn't set. */
export function dailyGoalStatus(logged: number, goals: TimeGoals, now: Date): GoalStatus | null {
  const goal = goals.dailyHours * 60;
  if (goal <= 0) return null;
  // Nothing is expected on a day off, though time logged on one still counts.
  if (!goals.workDays.includes(now.getDay()) && logged < goal) {
    return {
      state: 'dayOff',
      percent: Math.round((logged / goal) * 100),
      summary: `${worked(logged)} of ${worked(goal)}`,
      advice: 'Not one of your working days',
    };
  }
  const passed = dayPassed(goals, now);
  const timeLeft = (1 - passed) * (toMinutes(goals.dayEnd) - toMinutes(goals.dayStart));
  return status(
    { logged, goal, expected: goal * passed, timeLeft },
    (remaining) => `${worked(remaining)} to go with ${worked(timeLeft)} of the day left`,
  );
}

/** This week against the weekly goal, spread over the working days. Null when it isn't set. */
export function weeklyGoalStatus(logged: number, goals: TimeGoals, now: Date): GoalStatus | null {
  const goal = goals.weeklyHours * 60;
  if (goal <= 0 || goals.workDays.length === 0) return null;
  const today = now.getDay();
  const isWorkDay = goals.workDays.includes(today);
  const passed = isWorkDay ? dayPassed(goals, now) : 0;
  const done = goals.workDays.filter((day) => day < today).length + passed;
  const later = goals.workDays.filter((day) => day > today).length;
  const todayLeft = isWorkDay ? 1 - passed : 0;
  const dayLength = toMinutes(goals.dayEnd) - toMinutes(goals.dayStart);
  // Today counts as a day left while any of it remains.
  const daysLeft = later + (todayLeft > 0 ? 1 : 0);

  return status(
    {
      logged,
      goal,
      expected: (goal * done) / goals.workDays.length,
      timeLeft: (later + todayLeft) * dayLength,
    },
    (remaining) =>
      daysLeft > 1
        ? `${worked(remaining / daysLeft)} a day needed over the ${daysLeft} days left`
        : `${worked(remaining)} to go on your last day`,
  );
}

/** The day the week starts counting as almost over: Thursday, with Sunday as 0. */
const LATE_WEEK_DAY = 4;

/** Whether the week is almost over with the weekly goal behind. */
export function isWeekBehind(now: Date, weekly: GoalStatus | null): boolean {
  return (
    now.getDay() >= LATE_WEEK_DAY && (weekly?.state === 'behind' || weekly?.state === 'offTrack')
  );
}

/** The fewest days in a row worth calling a streak. */
export const STREAK_DAYS = 3;

/**
 * The days in a row, up to today, on which the daily goal was hit, or on which any time was
 * logged when there is no daily goal. A day off that missed doesn't break the run, and neither
 * does today while it is still going.
 */
export function goalStreak(entries: TimeEntry[], today: Date, goals: TimeGoals): number {
  const minutes = new Map<string, number>();
  for (const e of entries) minutes.set(e.date, (minutes.get(e.date) ?? 0) + workedMinutes(e));
  if (minutes.size === 0) return 0;
  const needed = goals.dailyHours > 0 ? goals.dailyHours * 60 : 1;
  const hit = (day: Date) => (minutes.get(toDateKey(day)) ?? 0) >= needed;
  const earliest = [...minutes.keys()].sort()[0];
  let streak = 0;
  let day = hit(today) ? today : addDays(today, -1);
  while (toDateKey(day) >= earliest) {
    if (hit(day)) streak += 1;
    else if (goals.workDays.includes(day.getDay())) break;
    day = addDays(day, -1);
  }
  return streak;
}
