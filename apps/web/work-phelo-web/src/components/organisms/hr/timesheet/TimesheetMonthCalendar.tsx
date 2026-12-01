import { Lock } from 'lucide-react';
import { cardClass, cn } from '@/lib/utils';
import { addDays, getSundayOf, WEEKDAYS } from '@/components/molecules/hr/scheduling/WeekSelector';
import { formatWorked, toDateKey, totalMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

const DAYS_IN_WEEK = 7;
/** Projects named in a day before the rest are only counted. */
const MAX_PROJECTS_SHOWN = 2;

interface Props {
  /** Any day within the month shown. */
  date: Date;
  /** Your own entries. */
  entries: TimeEntry[];
  programmeNames: Map<string, string>;
  isDayLocked: (date: string) => boolean;
  /** Opens a day that has time on it. */
  onOpenDay: (date: string) => void;
}

/** The weeks, Sunday first, that cover the month. */
function getCalendarDays(date: Date): Date[] {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const weeks = Math.ceil((first.getDay() + last.getDate()) / DAYS_IN_WEEK);
  const start = getSundayOf(first);
  return Array.from({ length: weeks * DAYS_IN_WEEK }, (_, i) => addDays(start, i));
}

/** Your own month, laid out as a calendar. */
export function TimesheetMonthCalendar({
  date,
  entries,
  programmeNames,
  isDayLocked,
  onOpenDay,
}: Props) {
  const today = new Date().toDateString();
  const days = getCalendarDays(date);
  const monthKey = toDateKey(date).slice(0, 7);
  const monthMinutes = totalMinutes(entries.filter((e) => e.date.startsWith(monthKey)));

  return (
    <div className="flex flex-col min-h-full">
      <div className={cardClass('flex flex-col flex-1 overflow-hidden min-w-140')}>
        <div className="grid grid-cols-7 bg-gray-50 border-b border-gray-200">
          {WEEKDAYS.map(({ label }) => (
            <div
              key={label}
              className="py-3 text-center text-xs font-semibold tracking-wider text-gray-500 border-l border-gray-200 first:border-l-0"
            >
              {label}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 flex-1 auto-rows-[minmax(6rem,1fr)] gap-px bg-gray-100">
          {days.map((day) => {
            const inMonth = day.getMonth() === date.getMonth();
            const isToday = day.toDateString() === today;
            const dayEntries = entries.filter((e) => e.date === toDateKey(day));
            const projectIds = [...new Set(dayEntries.map((e) => e.programmeId))];
            const opens = inMonth && dayEntries.length > 0;
            const open = () => onOpenDay(toDateKey(day));
            return (
              <div
                key={day.toDateString()}
                role={opens ? 'button' : undefined}
                tabIndex={opens ? 0 : undefined}
                onClick={opens ? open : undefined}
                onKeyDown={
                  opens
                    ? (e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        open();
                      }
                    : undefined
                }
                className={cn(
                  'flex flex-col p-2',
                  !inMonth ? 'bg-gray-50' : isToday ? 'bg-blue-100' : 'bg-white',
                  opens && 'cursor-pointer hover:bg-blue-50',
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      !inMonth ? 'text-gray-300' : isToday ? 'text-brand' : 'text-gray-600',
                    )}
                  >
                    {day.getDate()}
                  </span>
                  {inMonth && isDayLocked(toDateKey(day)) && (
                    <Lock className="w-3 h-3 text-gray-400" aria-label="Locked" />
                  )}
                </div>
                {inMonth && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-0.5 min-w-0">
                    <span
                      className={cn(
                        'text-sm',
                        dayEntries.length ? 'font-semibold text-gray-800' : 'text-gray-300',
                      )}
                    >
                      {formatWorked(totalMinutes(dayEntries))}
                    </span>
                    {projectIds.slice(0, MAX_PROJECTS_SHOWN).map((id) => (
                      <span key={id} className="w-full truncate text-center text-xs text-gray-500">
                        {programmeNames.get(id)}
                      </span>
                    ))}
                    {projectIds.length > MAX_PROJECTS_SHOWN && (
                      <span className="text-xs text-gray-400">
                        +{projectIds.length - MAX_PROJECTS_SHOWN} more
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-semibold">
          <span className="text-gray-500">Month total</span>
          <span className="text-gray-800">{formatWorked(monthMinutes)}</span>
        </div>
      </div>
    </div>
  );
}
