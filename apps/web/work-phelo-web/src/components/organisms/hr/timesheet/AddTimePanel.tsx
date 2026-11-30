'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { TimeEntryDraft, TimeEntryRow } from '@/components/molecules/hr/timesheet/TimeEntryRow';
import { isActivityDone, programmeActivities } from '@/lib/programmeActivities';
import { useMyProfile } from '@/hooks/hr/useEmployees';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { useToast } from '@/hooks/useToast';
import {
  formatWorked,
  isEndBeforeStart,
  timesOverlap,
  totalMinutes,
  workedMinutes,
} from '@/lib/timesheetTime';
import type { TimeEntry } from '@/types/timesheet';

const emptyEntry = (id: number): TimeEntryDraft => ({
  id,
  programmeId: '',
  activity: '',
  startTime: '',
  endTime: '',
});

interface Props {
  /** The day the form opens on, YYYY-MM-DD. */
  initialDate: string;
  /** The times the first row opens with, e.g. those dragged over on the calendar. */
  initialTimes?: { startTime: string; endTime: string };
  /** A day's saved entries being changed, or copied to another day. */
  source?: { mode: 'edit' | 'duplicate'; entries: TimeEntry[] };
  isOpen: boolean;
  onClose: () => void;
}

/** Your time worked on one day, across as many projects as needed. */
export function AddTimePanel({ initialDate, initialTimes, source, isOpen, onClose }: Props) {
  const toast = useToast();
  const { data: me } = useMyProfile();
  const {
    programmes,
    entries: savedEntries,
    addEntries,
    replaceEntries,
    addActivities,
  } = useTimesheetData();
  // Null until changed, so the panel opens on the day being viewed.
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [rows, setRows] = useState(() => [emptyEntry(1)]);
  const [error, setError] = useState('');
  // The rows take the given times, or the day's entries, each time the panel opens.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setRows(
        source?.entries.length
          ? source.entries.map((entry, i) => ({
              ...emptyEntry(i + 1),
              // A copy is saved as new entries, leaving these as they are.
              entryId: source.mode === 'edit' ? entry.id : undefined,
              programmeId: entry.programmeId,
              activity: entry.activity,
              startTime: entry.startTime,
              endTime: entry.endTime,
            }))
          : [{ ...emptyEntry(1), ...initialTimes }],
      );
    }
  }

  const editing = source?.mode === 'edit';
  /** The entries being edited, which the rows take the place of. */
  const replaced = editing ? source.entries : [];
  // A copy is for another day, so its date is left to be picked.
  const date = pickedDate ?? (source ? (replaced[0]?.date ?? '') : initialDate);
  // Time is logged only against projects you manage or are a member of.
  const projectOptions = programmes
    .filter(
      (p) =>
        // An entry being edited keeps its project even if you have since left it.
        replaced.some((e) => e.programmeId === p.id) ||
        (!p.archived && !!me && (p.managerId === me.id || p.memberIds.includes(me.id))),
    )
    .map((p) => ({ value: p.id, label: p.name, sublabel: p.donor?.name }));

  const activityOptionsFor = (programmeId: string) => {
    const programme = programmes.find((p) => p.id === programmeId);
    if (!programme) return [];
    const logged = savedEntries.filter((e) => e.programmeId === programmeId);
    return programmeActivities(programme, logged)
      .filter((name) => !isActivityDone(programme, name))
      .map((name) => ({ value: name, label: name }));
  };

  /** A new row starts where the one before it ended. */
  const addRow = () =>
    setRows((list) => [
      ...list,
      {
        ...emptyEntry(Math.max(...list.map((e) => e.id)) + 1),
        startTime: list[list.length - 1].endTime,
      },
    ]);

  /** A changed end time carries to the next row, unless that row's start was set to something else. */
  const changeRow = (changed: TimeEntryDraft) => {
    setError('');
    setRows((list) => {
      const index = list.findIndex((e) => e.id === changed.id);
      const previousEnd = list[index].endTime;
      return list.map((e, i) => {
        if (i === index) return changed;
        const follows = i === index + 1 && (!e.startTime || e.startTime === previousEnd);
        return follows ? { ...e, startTime: changed.endTime } : e;
      });
    });
  };

  const handleClose = () => {
    setPickedDate(null);
    setRows([emptyEntry(1)]);
    setError('');
    onClose();
  };

  /** What stops the rows being saved, if anything. */
  const findProblem = (employeeId: string): string => {
    if (!date) return 'Pick the date the time was worked';
    if (source?.mode === 'duplicate' && date === source.entries[0]?.date) {
      return 'Pick a different day from the one being copied';
    }
    if (rows.some((row) => !row.programmeId)) return 'Select a project on every row';
    if (rows.some((row) => !row.activity.trim())) return 'Select an activity on every row';
    if (rows.some((row) => !projectOptions.some((o) => o.value === row.programmeId))) {
      return 'One of these projects is archived, or you are no longer on it';
    }
    // A completed activity can still be typed in as if it were new. An edit may keep the one it has.
    const closed = rows.find((row) => {
      const saved = replaced.find((e) => e.id === row.entryId);
      if (saved?.programmeId === row.programmeId && saved.activity === row.activity) return false;
      const programme = programmes.find((p) => p.id === row.programmeId);
      return !!programme && isActivityDone(programme, row.activity);
    });
    if (closed) return `“${closed.activity.trim()}” is completed. Reopen it to log time against it`;
    if (rows.some(isEndBeforeStart)) return 'An end time is before its start time';
    if (rows.some((row) => workedMinutes(row) === 0)) {
      return 'Give every row a start time and a later end time';
    }
    if (rows.some((row, i) => rows.slice(i + 1).some((other) => timesOverlap(row, other)))) {
      return 'Two rows cover the same time';
    }
    const sameDay = savedEntries.filter(
      (e) => e.employeeId === employeeId && e.date === date && !replaced.some((r) => r.id === e.id),
    );
    if (rows.some((row) => sameDay.some((saved) => timesOverlap(row, saved)))) {
      return 'Some of this time is already logged on this date';
    }
    return '';
  };

  const handleSave = () => {
    if (!me) return;
    const problem = findProblem(me.id);
    if (problem) return setError(problem);
    const inputs = rows.map((row) => ({
      id: row.entryId,
      employeeId: me.id,
      date,
      programmeId: row.programmeId,
      activity: row.activity.trim(),
      startTime: row.startTime,
      endTime: row.endTime,
    }));
    if (editing) {
      replaceEntries(
        replaced.map((e) => e.id),
        inputs,
      );
    } else addEntries(inputs);
    // An activity made here joins its project's list.
    for (const programmeId of new Set(rows.map((r) => r.programmeId))) {
      addActivities(
        programmeId,
        rows.filter((r) => r.programmeId === programmeId).map((r) => r.activity),
      );
    }
    toast.success(editing ? 'Time updated' : 'Time saved');
    handleClose();
  };

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={handleClose}
      title={editing ? 'Edit Time' : source ? 'Duplicate Time' : 'Add Time'}
      description={
        editing
          ? 'Change the time logged on this day.'
          : source
            ? 'Pick the day to copy this time to.'
            : 'Record the time worked on each project for the day.'
      }
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!me}>
            {editing ? 'Save Changes' : 'Save Time'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {(!me || projectOptions.length === 0) && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            {!me
              ? 'Your account isn’t linked to an employee record, so time can’t be logged.'
              : 'You aren’t a member or manager of any project yet. Add one under Programmes & Projects.'}
          </p>
        )}

        <div className="sm:w-60">
          <DatePicker
            label="Date"
            size="sm"
            value={date}
            onChange={(value) => {
              setError('');
              setPickedDate(value);
            }}
          />
        </div>

        <div className="flex flex-col gap-3">
          {rows.map((row) => (
            <TimeEntryRow
              key={row.id}
              entry={row}
              projectOptions={projectOptions}
              activityOptions={activityOptionsFor(row.programmeId)}
              onChange={changeRow}
              // The last row stays, so there is always one to fill in.
              onRemove={
                rows.length > 1
                  ? () => setRows((list) => list.filter((e) => e.id !== row.id))
                  : undefined
              }
            />
          ))}
        </div>

        <Button size="sm" variant="outline" className="gap-1.5 self-start" onClick={addRow}>
          <Plus className="w-4 h-4" />
          Add Another Project
        </Button>

        <div className="flex justify-between gap-3 border-t border-gray-200 pt-3">
          <span className="text-sm font-semibold text-gray-600">Total Hours</span>
          <span className="text-sm font-bold text-gray-900">
            {formatWorked(totalMinutes(rows))}
          </span>
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </SidePanel>
  );
}
