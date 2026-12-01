'use client';

import { useState } from 'react';
import { WEEKDAYS } from '@/components/molecules/hr/scheduling/WeekSelector';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { Modal } from '@/components/organisms/shared/Modal';
import { useToast } from '@/hooks/useToast';
import { DEFAULT_GOALS } from '@/lib/timesheetGoals';
import { toMinutes } from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';
import { useTimesheetGoalsStore } from '@/store/timesheetGoals.store';

interface Props {
  employeeId: string;
  onClose: () => void;
}

/** Sets your daily and weekly goals and your working time. Mount it only while it is open. */
export function TimeGoalsModal({ employeeId, onClose }: Props) {
  const saved = useTimesheetGoalsStore((s) => s.goals[employeeId]) ?? DEFAULT_GOALS;
  const setGoals = useTimesheetGoalsStore((s) => s.setGoals);
  const toast = useToast();
  const [daily, setDaily] = useState(String(saved.dailyHours || ''));
  const [weekly, setWeekly] = useState(String(saved.weeklyHours || ''));
  const [workDays, setWorkDays] = useState(saved.workDays);
  const [dayStart, setDayStart] = useState(saved.dayStart);
  const [dayEnd, setDayEnd] = useState(saved.dayEnd);
  const [error, setError] = useState('');

  const submit = () => {
    // A goal left blank is not set.
    const dailyHours = Number(daily || 0);
    const weeklyHours = Number(weekly || 0);
    if (!(dailyHours >= 0 && dailyHours <= 24)) return setError('A day has at most 24 hours');
    if (!(weeklyHours >= 0 && weeklyHours <= 168)) return setError('A week has at most 168 hours');
    if (workDays.length === 0) return setError('Pick at least one working day');
    if (!dayStart || !dayEnd || toMinutes(dayEnd) <= toMinutes(dayStart)) {
      return setError('Give a start time and a later end time');
    }
    setGoals(employeeId, { dailyHours, weeklyHours, workDays, dayStart, dayEnd });
    toast.success('Goals saved');
    onClose();
  };

  const field = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    setError('');
    set(e.target.value);
  };

  const toggleDay = (day: number) => {
    setError('');
    setWorkDays((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day]));
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="My Time Goals"
      description="Leave a goal blank to go without it. Your pace is measured over your working time."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Daily Goal (hours)"
          type="number"
          min={0}
          max={24}
          step="0.5"
          value={daily}
          onChange={field(setDaily)}
        />
        <Input
          label="Weekly Goal (hours)"
          type="number"
          min={0}
          max={168}
          step="0.5"
          value={weekly}
          onChange={field(setWeekly)}
        />
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-sm font-bold text-gray-900">Working Days</span>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map(({ label }, day) => (
              <button
                key={label}
                type="button"
                aria-pressed={workDays.includes(day)}
                onClick={() => toggleDay(day)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                  workDays.includes(day)
                    ? 'border-brand bg-brand text-white'
                    : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <Input label="Day Starts" type="time" value={dayStart} onChange={field(setDayStart)} />
        <Input label="Day Ends" type="time" value={dayEnd} onChange={field(setDayEnd)} />
      </div>
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
    </Modal>
  );
}
