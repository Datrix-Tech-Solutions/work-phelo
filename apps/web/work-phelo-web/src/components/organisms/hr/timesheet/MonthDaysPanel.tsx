import { Lock } from 'lucide-react';
import { LockButton } from '@/components/molecules/hr/timesheet/LockButton';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { formatWorked, totalMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

interface Props {
  isOpen: boolean;
  /** YYYY-MM; empty before any month has been picked. */
  month: string;
  employeeName: string;
  /** The person's entries in that month. */
  entries: TimeEntry[];
  programmeNames: Map<string, string>;
  onOpenDay: (date: string) => void;
  isDayLocked: (date: string) => boolean;
  /** Whether the whole month, up to today, is locked. */
  locked: boolean;
  /** Whether the person may lock at all. */
  showLock: boolean;
  /** Off for a month still to come. */
  canLock: boolean;
  onToggleLock: () => void;
  onClose: () => void;
}

/** The days of a month with time on them, each opening that day. */
export function MonthDaysPanel({
  isOpen,
  month,
  employeeName,
  entries,
  programmeNames,
  onOpenDay,
  isDayLocked,
  locked,
  showLock,
  canLock,
  onToggleLock,
  onClose,
}: Props) {
  const days = [...new Set(entries.map((e) => e.date))].sort();
  const title = month
    ? new Date(`${month}-01T00:00:00`).toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
      })
    : '';

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description={employeeName}
      width="sm:w-[480px]"
      footer={
        showLock ? (
          <div className="flex justify-end">
            <LockButton locked={locked} what="Month" disabled={!canLock} onClick={onToggleLock} />
          </div>
        ) : undefined
      }
    >
      {days.length === 0 ? (
        <p className="text-sm text-gray-400">No time logged this month.</p>
      ) : (
        <div className="shrink-0">
          <ul className="divide-y divide-gray-100">
            {days.map((day) => {
              const date = new Date(`${day}T00:00:00`);
              const own = entries.filter((e) => e.date === day);
              const projects = [
                ...new Set(own.map((e) => programmeNames.get(e.programmeId) ?? 'Unknown project')),
              ];
              return (
                <li key={day}>
                  <button
                    type="button"
                    onClick={() => onOpenDay(day)}
                    className="grid w-full cursor-pointer grid-cols-[3rem_2px_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-gray-50"
                  >
                    <span className="flex flex-col text-right text-xs leading-tight tabular-nums">
                      <span className="text-sm font-semibold text-gray-800">{date.getDate()}</span>
                      <span className="text-gray-400">
                        {date.toLocaleDateString('en-GB', { weekday: 'short' })}
                      </span>
                    </span>
                    <span className="h-8 rounded-full bg-blue-500" />
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-gray-900">
                        {isDayLocked(day) && (
                          <Lock
                            className="w-3.5 h-3.5 shrink-0 text-gray-400"
                            aria-label="Locked"
                          />
                        )}
                        <span className="truncate">{projects.join(', ')}</span>
                      </span>
                      <span className="truncate text-xs text-gray-500">
                        {own.length} {own.length === 1 ? 'entry' : 'entries'}
                      </span>
                    </span>
                    <span className="text-sm font-medium tabular-nums text-gray-700">
                      {formatWorked(totalMinutes(own))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-between gap-3 border-t border-gray-200 px-2 py-2.5">
            <span className="text-sm font-semibold text-gray-600">Total</span>
            <span className="text-sm font-bold tabular-nums text-gray-900">
              {formatWorked(totalMinutes(entries))}
            </span>
          </div>
        </div>
      )}
    </SidePanel>
  );
}
