'use client';

import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { CreatableSearchSelect } from '@/components/atoms/CreatableSearchSelect';
import { Input } from '@/components/atoms/Input';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useSubmittedEntries } from '@/hooks/hr/useSubmittedEntries';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { formatDate } from '@/lib/formatters';
import { isActivityDone, programmeActivities } from '@/lib/programmeActivities';
import { isDayLocked } from '@/lib/timesheetLock';
import {
  formatWorked,
  isEndBeforeStart,
  timesOverlap,
  totalMinutes,
  workedMinutes,
} from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';
import type { Programme, TimeEntry } from '@/types/timesheet';

interface Draft {
  activity: string;
  /** HH:mm, 24-hour. */
  startTime: string;
  endTime: string;
}

const EMPTY: Draft = { activity: '', startTime: '', endTime: '' };

// Name, activity, start, end and duration in one line; the fields stack on narrow screens.
const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_3rem] items-center gap-x-1.5 gap-y-1 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_6.5rem_6.5rem_3rem]';
const TIME_FIELD = 'px-2.5 py-1.5 text-sm';

interface Props {
  employeeId: string;
  /** Today, YYYY-MM-DD. */
  date: string;
  /** Those you manage or are a member of. */
  programmes: Programme[];
  /** Every programme, to name time logged on one you can no longer add to. */
  allProgrammes: Programme[];
  /** What you have already logged today. */
  logged: TimeEntry[];
  className?: string;
}

/** Today's time, filled in straight against your programmes. */
export function QuickLogCard({
  employeeId,
  date,
  programmes,
  allProgrammes,
  logged,
  className,
}: Props) {
  const { saveEntries, lockedDays } = useTimeSheetRecords();
  const { save, saving } = useSaveAction();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState('');
  const locked = isDayLocked(lockedDays, employeeId, date);
  const submitted = useSubmittedEntries(logged);
  // Time already logged stays listed, even on a programme no longer open to you.
  const listed = [
    ...programmes,
    ...allProgrammes.filter(
      (p) =>
        !programmes.some((own) => own.id === p.id) && logged.some((e) => e.programmeId === p.id),
    ),
  ];

  /** The programmes with anything filled in. */
  const filled = programmes
    .map((programme) => ({ programme, ...EMPTY, ...drafts[programme.id] }))
    .filter((row) => row.activity || row.startTime || row.endTime);

  const change = (programmeId: string, changes: Partial<Draft>) => {
    setError('');
    setDrafts((all) => ({
      ...all,
      [programmeId]: { ...EMPTY, ...all[programmeId], ...changes },
    }));
  };

  /** What stops the filled rows being saved, if anything. */
  const findProblem = (): string => {
    for (const [i, row] of filled.entries()) {
      const { name } = row.programme;
      if (!row.activity.trim()) return `Select an activity for ${name}`;
      if (isActivityDone(row.programme, row.activity)) {
        return `“${row.activity.trim()}” is completed. Reopen it to log time against it`;
      }
      if (isEndBeforeStart(row)) return `${name}: the end time is before the start time`;
      if (workedMinutes(row) === 0) return `${name}: give a start time and a later end time`;
      if (filled.slice(i + 1).some((other) => timesOverlap(row, other))) {
        return 'Two rows cover the same time';
      }
      if (logged.some((entry) => timesOverlap(row, entry))) {
        return `${name}: some of this time is already logged today`;
      }
    }
    return '';
  };

  const handleSave = async () => {
    const problem = findProblem();
    if (problem) return setError(problem);
    const rows = filled.map((row) => ({
      programmeId: row.programme.id,
      activity: row.activity.trim(),
      startTime: row.startTime,
      endTime: row.endTime,
    }));
    const saved = await save(
      () => saveEntries(date, rows),
      'Failed to save the time',
      'Time saved',
    );
    if (saved) setDrafts({});
  };

  return (
    <DashboardCard
      title="Log Today’s Time"
      subtitle={locked ? 'Today is locked' : 'Fill in the projects you worked on'}
      className={className}
      isEmpty={listed.length === 0}
      emptyText="You aren’t a member or manager of any project yet."
      action={
        // Only today is logged here, so the date is shown and not picked.
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-gray-500">
          <CalendarDays className="w-3.5 h-3.5" />
          {formatDate(`${date}T12:00:00`)}
        </span>
      }
    >
      <div className="flex h-full flex-col gap-2">
        <ul className="flex-1 min-h-0 divide-y divide-gray-100 overflow-y-auto">
          {listed.map((programme) => {
            const draft = { ...EMPTY, ...drafts[programme.id] };
            const own = logged.filter((e) => e.programmeId === programme.id);
            // Waiting for approval or already approved.
            const sent = totalMinutes(own.filter((e) => submitted.has(e.id)));
            const open = programmes.some((p) => p.id === programme.id);
            const editable = open && !locked;
            return (
              <li key={programme.id} className={ROW_GRID}>
                <div className="col-span-4 min-w-0 md:col-span-1">
                  <p className="truncate text-sm font-medium text-gray-900">{programme.name}</p>
                  <p className="truncate text-xs text-gray-400">
                    {own.length > 0 ? (
                      <>
                        <span className="font-semibold text-gray-700">
                          {formatWorked(totalMinutes(own))}
                        </span>{' '}
                        logged
                        {sent > 0 && (
                          <>
                            {' · '}
                            <span className="font-semibold text-green-700">
                              {formatWorked(sent)}
                            </span>{' '}
                            submitted
                          </>
                        )}
                      </>
                    ) : (
                      (programme.donor?.name ?? 'Nothing logged yet')
                    )}
                  </p>
                </div>
                {editable && (
                  <>
                    <div className="col-span-4 md:col-span-1">
                      <CreatableSearchSelect
                        size="xs"
                        placeholder="Activity"
                        options={programmeActivities(programme)
                          .filter((name) => !isActivityDone(programme, name))
                          .map((name) => ({ value: name, label: name }))}
                        value={draft.activity}
                        onChange={(activity) => change(programme.id, { activity })}
                      />
                    </div>
                    <Input
                      type="time"
                      className={TIME_FIELD}
                      aria-label={`${programme.name} start time`}
                      value={draft.startTime}
                      onChange={(e) => change(programme.id, { startTime: e.target.value })}
                    />
                    <Input
                      type="time"
                      className={TIME_FIELD}
                      aria-label={`${programme.name} end time`}
                      value={draft.endTime}
                      onChange={(e) => change(programme.id, { endTime: e.target.value })}
                    />
                    <span className="text-right text-xs tabular-nums text-gray-500">
                      {formatWorked(workedMinutes(draft))}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        {/* Nothing to save until a row is filled in. */}
        {(filled.length > 0 || error) && (
          <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-2">
            <span className={cn('text-sm', error ? 'text-red-500' : 'text-gray-500')}>
              {error || `To save: ${formatWorked(totalMinutes(filled))}`}
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={handleSave}
              disabled={locked || filled.length === 0}
              isLoading={saving}
              loadingText="Saving…"
            >
              Save Time
            </Button>
          </div>
        )}
      </div>
    </DashboardCard>
  );
}
