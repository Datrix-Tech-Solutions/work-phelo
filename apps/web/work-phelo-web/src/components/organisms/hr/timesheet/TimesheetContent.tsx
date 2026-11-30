'use client';

import { useMemo, useState } from 'react';
import { useEmployees, useMyProfile } from '@/hooks/hr/useEmployees';
import { useDepartmentOptions } from '@/hooks/hr/useDepartments';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { toDateKey } from '@/lib/timesheetTime';
import { TimesheetToolbar } from '@/components/molecules/hr/timesheet/TimesheetToolbar';
import { SchedulingGridSkeleton } from '@/components/molecules/hr/scheduling/SchedulingGridSkeleton';
import { MonthDaysPanel } from '@/components/organisms/hr/timesheet/MonthDaysPanel';
import { TimesheetGrid } from '@/components/organisms/hr/timesheet/TimesheetGrid';
import { DayEntriesModal } from '@/components/organisms/hr/timesheet/DayEntriesModal';
import type { TimeEntry } from '@/types/timesheet';
import { AddTimePanel } from '@/components/organisms/hr/timesheet/AddTimePanel';
import { TimesheetDayGrid } from '@/components/organisms/hr/timesheet/TimesheetDayGrid';
import { TimesheetMonthCalendar } from '@/components/organisms/hr/timesheet/TimesheetMonthCalendar';
import {
  getTimesheetColumns,
  shiftTimesheetDate,
  TimesheetScope,
  TimesheetView,
} from '@/lib/timesheetPeriod';

export function TimesheetContent() {
  const [scope, setScope] = useState<TimesheetScope>('me');
  const [addingTime, setAddingTime] = useState(false);
  const [draggedTimes, setDraggedTimes] = useState<{ startTime: string; endTime: string }>();
  // A person's day opened from the calendar.
  const [openDay, setOpenDay] = useState<{ employeeId: string; date: string }>();
  // A person's month opened from the yearly view. Kept while closing, so the panel can slide away.
  const [openMonth, setOpenMonth] = useState({ employeeId: '', month: '', isOpen: false });
  const [source, setSource] = useState<{ mode: 'edit' | 'duplicate'; entries: TimeEntry[] }>();
  const [view, setView] = useState<TimesheetView>('weekly');
  const [date, setDate] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');

  const { data: me, isLoading: meLoading } = useMyProfile();
  const { data: empData, isLoading: employeesLoading } = useEmployees({
    search: search || undefined,
    departmentId: departmentId || undefined,
    limit: 100,
  });
  const organizationEmployees = useMemo(
    () =>
      (empData?.data ?? []).filter(
        (e) => e.employmentStatus !== 'OFFBOARDED' && e.employmentStatus !== 'TERMINATED',
      ),
    [empData],
  );
  const isMe = scope === 'me';
  const employees = isMe ? (me ? [me] : []) : organizationEmployees;
  const isLoading = isMe ? meLoading : employeesLoading;
  const { data: departments = [] } = useDepartmentOptions();
  const { entries, programmes } = useTimesheetData();
  const programmeNames = new Map(programmes.map((p) => [p.id, p.name]));
  const dateKey = toDateKey(date);
  const columns = useMemo(() => getTimesheetColumns(view, date), [view, date]);

  const nameOf = (employeeId: string) => {
    const employee = employees.find((e) => e.id === employeeId);
    return employee ? `${employee.firstName} ${employee.lastName}` : 'Unknown employee';
  };
  /** A person's entries on a day, earliest first. */
  const entriesOn = (employeeId: string, day: string) =>
    entries
      .filter((e) => e.employeeId === employeeId && e.date === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const showDay = (employeeId: string, day: string) => setOpenDay({ employeeId, date: day });
  const closeMonth = () => setOpenMonth((m) => ({ ...m, isOpen: false }));
  const openFrom = (mode: 'edit' | 'duplicate') => {
    if (!openDay) return;
    setSource({ mode, entries: entriesOn(openDay.employeeId, openDay.date) });
    setOpenDay(undefined);
    closeMonth();
    setDraggedTimes(undefined);
    setAddingTime(true);
  };

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      <TimesheetToolbar
        scope={scope}
        onScopeChange={setScope}
        search={search}
        onSearchChange={setSearch}
        departmentId={departmentId}
        onDepartmentChange={setDepartmentId}
        departments={departments}
        view={view}
        onViewChange={setView}
        date={date}
        onPrev={() => setDate((d) => shiftTimesheetDate(view, d, -1))}
        onNext={() => setDate((d) => shiftTimesheetDate(view, d, 1))}
        onToday={setDate}
        onAddTime={() => {
          setDraggedTimes(undefined);
          setSource(undefined);
          setAddingTime(true);
        }}
      />

      <div className="flex-1 overflow-auto">
        {isMe && view === 'monthly' ? (
          <TimesheetMonthCalendar
            date={date}
            entries={entries.filter((e) => e.employeeId === me?.id)}
            programmeNames={programmeNames}
            onOpenDay={(day) => me && showDay(me.id, day)}
          />
        ) : isLoading ? (
          <SchedulingGridSkeleton columns={columns.length} />
        ) : view === 'daily' ? (
          <TimesheetDayGrid
            employees={employees}
            entries={entries.filter((e) => e.date === dateKey)}
            programmeNames={programmeNames}
            showName={!isMe}
            selectableId={me?.id}
            onSelectTime={(startTime, endTime) => {
              setDraggedTimes({ startTime, endTime });
              setSource(undefined);
              setAddingTime(true);
            }}
            onOpenEntry={(entry) => showDay(entry.employeeId, entry.date)}
          />
        ) : (
          <TimesheetGrid
            entries={entries}
            employees={employees}
            columns={columns}
            showName={!isMe}
            onOpenCell={(employeeId, key) => {
              // A month covers many days, so they are listed to pick from.
              if (view === 'yearly') setOpenMonth({ employeeId, month: key, isOpen: true });
              else showDay(employeeId, key);
            }}
          />
        )}
      </div>

      <MonthDaysPanel
        isOpen={openMonth.isOpen}
        month={openMonth.month}
        employeeName={nameOf(openMonth.employeeId)}
        entries={entries.filter(
          (e) => e.employeeId === openMonth.employeeId && e.date.startsWith(openMonth.month),
        )}
        programmeNames={programmeNames}
        onOpenDay={(day) => showDay(openMonth.employeeId, day)}
        // Escape with a day's pop-up open closes only the pop-up.
        onClose={() => {
          if (!openDay) closeMonth();
        }}
      />

      {openDay && (
        <DayEntriesModal
          date={openDay.date}
          employeeName={nameOf(openDay.employeeId)}
          entries={entriesOn(openDay.employeeId, openDay.date)}
          programmeNames={programmeNames}
          isOwn={openDay.employeeId === me?.id}
          onDuplicate={() => openFrom('duplicate')}
          onEdit={() => openFrom('edit')}
          onClose={() => setOpenDay(undefined)}
        />
      )}

      <AddTimePanel
        isOpen={addingTime}
        initialDate={dateKey}
        initialTimes={draggedTimes}
        source={source}
        onClose={() => setAddingTime(false)}
      />
    </div>
  );
}
