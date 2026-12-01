'use client';

import { useEffect, useRef } from 'react';
import { Lock } from 'lucide-react';
import { DayEntryBlock, MIN_ENTRY_SPACE } from '@/components/molecules/hr/timesheet/DayEntryBlock';
import { DayColumn } from '@/components/molecules/hr/timesheet/DayColumn';
import { cardClass } from '@/lib/utils';
import { Employee } from '@/types/hr';
import { createDayScale } from '@/lib/dayScale';
import { formatWorked, toMinutes, totalMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

/** An hour's height, unless its entries need more room. */
const HOUR_HEIGHT = 56;
const TIME_COLUMN_WIDTH = 80;
const MIN_EMPLOYEE_COLUMN_WIDTH = 160;
/** The day opens scrolled to the start of the working day; earlier hours are above. */
const FIRST_VISIBLE_HOUR = 7;

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function formatHour(hour: number): string {
  return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

interface Props {
  employees: Employee[];
  /** The entries of the day shown. */
  entries: TimeEntry[];
  programmeNames: Map<string, string>;
  /** Off when only your own time is shown. */
  showName: boolean;
  /** Whose column time can be dragged over: yourself, as only your own time is logged. */
  selectableId?: string;
  isEmployeeLocked: (employeeId: string) => boolean;
  onSelectTime: (startTime: string, endTime: string) => void;
  onOpenEntry: (entry: TimeEntry) => void;
}

/** A calendar-style day: the hours run down the side, with a column for each employee. */
export function TimesheetDayGrid({
  employees,
  entries,
  programmeNames,
  showName,
  selectableId,
  isEmployeeLocked,
  onSelectTime,
  onOpenEntry,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasEmployees = employees.length > 0;
  // One scale for every column, as they share the hours down the side.
  const shown = new Set(employees.map((e) => e.id));
  const scale = createDayScale(
    entries.filter((e) => shown.has(e.employeeId)),
    HOUR_HEIGHT,
    MIN_ENTRY_SPACE,
  );
  const { positionOf } = scale;
  const hourHeight = (hour: number) => positionOf((hour + 1) * 60) - positionOf(hour * 60);
  const firstVisible = positionOf(FIRST_VISIBLE_HOUR * 60);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = firstVisible;
  }, [hasEmployees, firstVisible]);

  if (!hasEmployees) {
    return (
      <div className={cardClass('py-16 text-center text-sm text-gray-400')}>No employees found</div>
    );
  }

  const gridTemplateColumns = `${TIME_COLUMN_WIDTH}px repeat(${employees.length}, minmax(${MIN_EMPLOYEE_COLUMN_WIDTH}px, 1fr))`;
  const minWidth = TIME_COLUMN_WIDTH + employees.length * MIN_EMPLOYEE_COLUMN_WIDTH;

  return (
    <div ref={scrollRef} className={cardClass('h-full overflow-auto')}>
      <div style={{ minWidth }}>
        <div
          className="grid sticky top-0 z-20 bg-gray-50 border-b border-gray-200"
          style={{ gridTemplateColumns }}
        >
          <div className="sticky left-0 z-10 bg-gray-50 border-r border-gray-100" />
          {employees.map((emp) => (
            <div key={emp.id} className="px-3 py-2.5 text-center border-l border-gray-200">
              {showName && (
                <p className="text-sm font-medium text-gray-800 truncate">
                  {emp.firstName} {emp.lastName}
                </p>
              )}
              <p className="flex items-center justify-center gap-1 text-xs text-gray-400">
                {isEmployeeLocked(emp.id) && <Lock className="w-3 h-3" aria-label="Locked" />}
                Total {formatWorked(totalMinutes(entries.filter((e) => e.employeeId === emp.id)))}
              </p>
            </div>
          ))}
        </div>

        <div className="grid" style={{ gridTemplateColumns }}>
          <div className="sticky left-0 z-10 bg-gray-50 border-r border-gray-100">
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="border-b border-gray-100 px-3 pt-1 text-right text-xs font-medium text-gray-500"
                style={{ height: hourHeight(hour) }}
              >
                {formatHour(hour)}
              </div>
            ))}
          </div>

          {employees.map((emp) => (
            <DayColumn
              key={emp.id}
              scale={scale}
              entries={entries.filter((e) => e.employeeId === emp.id)}
              onSelect={emp.id === selectableId ? onSelectTime : undefined}
            >
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className="relative border-b border-gray-100"
                  style={{ height: hourHeight(hour) }}
                >
                  {/* Half-hour mark, which isn't midway once an hour is stretched */}
                  <div
                    className="absolute inset-x-0 border-t border-dashed border-gray-100"
                    style={{ top: positionOf(hour * 60 + 30) - positionOf(hour * 60) }}
                  />
                </div>
              ))}

              {entries
                .filter((e) => e.employeeId === emp.id)
                .map((entry) => (
                  <DayEntryBlock
                    key={entry.id}
                    entry={entry}
                    projectName={programmeNames.get(entry.programmeId) ?? 'Unknown project'}
                    top={positionOf(toMinutes(entry.startTime))}
                    bottom={positionOf(toMinutes(entry.endTime))}
                    onOpen={() => onOpenEntry(entry)}
                  />
                ))}
            </DayColumn>
          ))}
        </div>
      </div>
    </div>
  );
}
