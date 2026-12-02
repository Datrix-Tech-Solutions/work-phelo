'use client';

import { useState } from 'react';
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import type { ComponentProps } from 'react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { TimeEntryDraft, TimeEntryRow } from '@/components/molecules/hr/timesheet/TimeEntryRow';
import { cn } from '@/lib/utils';
import { isActivityDone, programmeActivities } from '@/lib/programmeActivities';
import { isDayLocked } from '@/lib/timesheetLock';
import { useMyProfile } from '@/hooks/hr/useEmployees';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { useAuthStore } from '@/store/auth.store';
import { useTimesheetProjectOrderStore } from '@/store/timesheetProjectOrder.store';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeEntries } from '@/hooks/hr/useTimeEntries';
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

/** A row that can be dragged to a new place by its handle. */
function SortableRow(props: ComponentProps<typeof TimeEntryRow>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: String(props.entry.id),
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative', isDragging && 'z-50 opacity-60 shadow-lg')}
    >
      {/* The card's left edge is the handle: no icon, it only shows a grab cursor and a tint on hover. */}
      <div
        {...attributes}
        {...listeners}
        aria-label="Drag to reorder"
        className="absolute inset-y-0 left-0 z-10 w-3 cursor-grab touch-none rounded-l-xl hover:bg-gray-100 active:cursor-grabbing"
      />
      <TimeEntryRow {...props} />
    </div>
  );
}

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
  const { save, saving } = useSaveAction();
  // A small move first, so clicking the handle isn't taken for a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const { data: me } = useMyProfile();
  const tenantId = useAuthStore((s) => s.user?.tenantId ?? '');
  const orderKey = `${tenantId}:${me?.id ?? ''}`;
  const savedOrder = useTimesheetProjectOrderStore((s) => s.orders[orderKey]);
  const setSavedOrder = useTimesheetProjectOrderStore((s) => s.setOrder);
  const { programmes, saveEntries, lockedDays } = useTimeSheetRecords();
  // Null until changed, so the panel opens on the day being viewed.
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [rows, setRows] = useState(() => [emptyEntry(1)]);
  const [error, setError] = useState('');
  // Opening afresh lists every project you are on, so only activities and times are filled in.
  const [listed, setListed] = useState(false);
  // The rows take the given times, or the day's entries, each time the panel opens.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      const place = (id: string) => {
        const at = savedOrder?.indexOf(id) ?? -1;
        // Projects not placed yet, such as new ones, come last in their usual order.
        return at < 0 ? Number.MAX_SAFE_INTEGER : at;
      };
      const mine = programmes
        .filter(
          (p) => !p.archived && !!me && (p.managerId === me.id || p.memberIds.includes(me.id)),
        )
        .sort((a, b) => place(a.id) - place(b.id));
      // A calendar drag, an edit or a copy keeps its own single form.
      const listAll = !source?.entries.length && !initialTimes && mine.length > 0;
      setListed(listAll);
      setRows(
        listAll
          ? mine.map((p, i) => ({ ...emptyEntry(i + 1), programmeId: p.id }))
          : source?.entries.length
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
  // What is already logged that day, to catch an overlap before saving.
  const { entries: sameDayEntries } = useTimeEntries(
    { from: date, to: date, employeeId: me?.id },
    isOpen && !!date && !!me,
  );
  /** Neither the day saved to, nor the one an edit takes entries from, can be locked. */
  const locked =
    !!me && [date, replaced[0]?.date ?? ''].some((day) => isDayLocked(lockedDays, me.id, day));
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
    return programmeActivities(programme)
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

  // Projects left blank are not part of the time being added.
  const used = listed
    ? rows.filter((row) => row.activity.trim() || row.startTime || row.endTime)
    : rows;

  const reorder = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = rows.findIndex((e) => String(e.id) === active.id);
    const to = rows.findIndex((e) => String(e.id) === over.id);
    if (from < 0 || to < 0) return;
    const moved = arrayMove(rows, from, to);
    setRows(moved);
    // Only the list of all your projects sets the order, not an edit or a copy.
    if (listed) {
      const ids = [...new Set(moved.map((e) => e.programmeId).filter(Boolean))];
      setSavedOrder(orderKey, [...ids, ...(savedOrder ?? []).filter((id) => !ids.includes(id))]);
    }
  };

  const handleClose = () => {
    setListed(false);
    setPickedDate(null);
    setRows([emptyEntry(1)]);
    setError('');
    onClose();
  };

  /** What stops the rows being saved, if anything. */
  const findProblem = (): string => {
    if (!date) return 'Pick the date the time was worked';
    if (!used.length) return 'Add time to at least one project';
    if (source?.mode === 'duplicate' && date === source.entries[0]?.date) {
      return 'Pick a different day from the one being copied';
    }
    if (used.some((row) => !row.programmeId)) return 'Select a project on every row';
    if (used.some((row) => !row.activity.trim())) return 'Select an activity on every row';
    if (used.some((row) => !projectOptions.some((o) => o.value === row.programmeId))) {
      return 'One of these projects is archived, or you are no longer on it';
    }
    // A completed activity can still be typed in as if it were new. An edit may keep the one it has.
    const closed = used.find((row) => {
      const saved = replaced.find((e) => e.id === row.entryId);
      if (saved?.programmeId === row.programmeId && saved.activity === row.activity) return false;
      const programme = programmes.find((p) => p.id === row.programmeId);
      return !!programme && isActivityDone(programme, row.activity);
    });
    if (closed) return `“${closed.activity.trim()}” is completed. Reopen it to log time against it`;
    if (used.some(isEndBeforeStart)) return 'An end time is before its start time';
    if (used.some((row) => workedMinutes(row) === 0)) {
      return 'Give every row a start time and a later end time';
    }
    if (used.some((row, i) => used.slice(i + 1).some((other) => timesOverlap(row, other)))) {
      return 'Two rows cover the same time';
    }
    const sameDay = sameDayEntries.filter((e) => !replaced.some((r) => r.id === e.id));
    if (used.some((row) => sameDay.some((saved) => timesOverlap(row, saved)))) {
      return 'Some of this time is already logged on this date';
    }
    return '';
  };

  const handleSave = async () => {
    if (!me || locked) return;
    const problem = findProblem();
    if (problem) return setError(problem);
    const inputs = used.map((row) => ({
      id: row.entryId,
      programmeId: row.programmeId,
      activity: row.activity.trim(),
      startTime: row.startTime,
      endTime: row.endTime,
    }));
    const saved = await save(
      () =>
        saveEntries(
          date,
          inputs,
          replaced.map((e) => e.id),
        ),
      'Failed to save the time',
      editing ? 'Time updated' : 'Time saved',
    );
    if (saved) handleClose();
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
          <Button
            onClick={handleSave}
            disabled={!me || locked}
            isLoading={saving}
            loadingText="Saving…"
          >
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

        {locked && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            This day is locked. Pick another day, or unlock it first.
          </p>
        )}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
          <SortableContext
            items={rows.map((e) => String(e.id))}
            strategy={verticalListSortingStrategy}
          >
            <div className="flex flex-col gap-3">
              {rows.map((row) => (
                <SortableRow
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
          </SortableContext>
        </DndContext>

        <Button size="sm" variant="outline" className="gap-1.5 self-start" onClick={addRow}>
          <Plus className="w-4 h-4" />
          Add Another Project
        </Button>

        <div className="flex justify-between gap-3 border-t border-gray-200 pt-3">
          <span className="text-sm font-semibold text-gray-600">Total Hours</span>
          <span className="text-sm font-bold text-gray-900">
            {formatWorked(totalMinutes(used))}
          </span>
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </SidePanel>
  );
}
