'use client';

import { useState } from 'react';
import { Flame, Target } from 'lucide-react';
import { addDays } from '@/components/molecules/hr/scheduling/WeekSelector';
import { Button } from '@/components/atoms/Button';
import { Modal } from '@/components/organisms/shared/Modal';
import { useMyProfile } from '@/hooks/hr/useEmployees';
import { useTimeEntries } from '@/hooks/hr/useTimeEntries';
import { useNow } from '@/hooks/useNow';
import { DEFAULT_GOALS, goalStreak, STREAK_DAYS } from '@/lib/timesheetGoals';
import { toDateKey, totalMinutes } from '@/lib/timesheetTime';
import { useTimesheetGoalsStore } from '@/store/timesheetGoals.store';

const STORAGE_KEY = 'timesheet-goal-celebrated';
/** How far back time is read to count the streak. */
const STREAK_HISTORY_DAYS = 30;

/** Whether this day's pop-up was already shown to this person. Browser storage may be unavailable. */
function wasShown(id: string): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === id;
  } catch {
    return false;
  }
}

function markShown(id: string) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Without storage it may show again, which is harmless.
  }
}

/**
 * Congratulates you, once a day, on hitting your daily goal, wherever you are in Time Sheet, and
 * says so when it makes a streak.
 */
export function DailyGoalCelebration() {
  const { data: me } = useMyProfile();
  const goals = useTimesheetGoalsStore((s) => (me ? s.goals[me.id] : undefined)) ?? DEFAULT_GOALS;
  const now = useNow();
  const today = toDateKey(now);
  // The day the pop-up was closed, so it goes away at once, whatever storage says.
  const [closedFor, setClosedFor] = useState('');
  const { entries } = useTimeEntries(
    { from: toDateKey(addDays(now, -STREAK_HISTORY_DAYS)), to: today, employeeId: me?.id },
    !!me && goals.dailyHours > 0,
  );

  const todayMinutes = totalMinutes(entries.filter((e) => e.date === today));
  const reached = goals.dailyHours > 0 && todayMinutes >= goals.dailyHours * 60;
  const id = me ? `${me.id}:${today}` : '';

  if (!reached || !id || closedFor === id || wasShown(id)) return null;
  const streak = goalStreak(entries, now, goals);
  const onStreak = streak >= STREAK_DAYS;
  const close = () => {
    markShown(id);
    setClosedFor(id);
  };

  return (
    <Modal
      isOpen
      onClose={close}
      title={onStreak ? 'You’re on a streak!' : 'Daily goal reached'}
      description={
        onStreak
          ? `${streak} days in a row hitting your daily goal.`
          : 'You’ve hit your daily target.'
      }
      width="max-w-sm"
      footer={<Button onClick={close}>Nice</Button>}
    >
      <div className="flex flex-col items-center gap-2 py-4 text-center">
        {onStreak ? (
          <Flame className="w-12 h-12 text-orange-500" />
        ) : (
          <Target className="w-12 h-12 text-green-600" />
        )}
        <p className="text-sm text-gray-600">
          {onStreak
            ? 'You’ve hit your daily target again. Keep it going!'
            : 'Hit it a few days in a row to start a streak.'}
        </p>
      </div>
    </Modal>
  );
}
