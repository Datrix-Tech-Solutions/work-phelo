import { Lock } from 'lucide-react';
import { cardClass, cn } from '@/lib/utils';
import { Employee } from '@/types/hr';
import { getSchedulingGridLayout } from '@/components/molecules/hr/scheduling/schedulingGridLayout';
import { TimesheetColumn } from '@/lib/timesheetPeriod';
import { formatWorked, totalMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

const TOTAL_COLUMN_WIDTH = 100;
/** Column width without the name column, so a year of months still fits. */
const MIN_OWN_COLUMN_WIDTH = 64;

interface Props {
  employees: Employee[];
  columns: TimesheetColumn[];
  entries: TimeEntry[];
  /** Off when only your own time is shown. */
  showName: boolean;
  isCellLocked: (employeeId: string, key: string) => boolean;
  /** Opens a cell with time on it; the key is its column's: a day, or a month in the yearly view. */
  onOpenCell: (employeeId: string, key: string) => void;
}

export function TimesheetGrid({
  employees,
  columns,
  entries,
  showName,
  isCellLocked,
  onOpenCell,
}: Props) {
  const layout = getSchedulingGridLayout(columns.length);
  // With names shown, each total sits under its name; your own view has a column for it instead.
  const gridTemplateColumns = showName
    ? layout.gridTemplateColumns
    : `repeat(${columns.length}, minmax(${MIN_OWN_COLUMN_WIDTH}px, 1fr)) ${TOTAL_COLUMN_WIDTH}px`;
  const minWidth = showName
    ? layout.minWidth
    : columns.length * MIN_OWN_COLUMN_WIDTH + TOTAL_COLUMN_WIDTH;
  const compact = columns.length > 7;

  return (
    // overflow-clip, not overflow-hidden: hidden would make the card a scroll
    // container and stop the employee column from sticking while columns scroll.
    <div className={cardClass('overflow-clip')} style={{ minWidth }}>
      <div className="grid bg-gray-50 border-b border-gray-200" style={{ gridTemplateColumns }}>
        {showName && (
          <div className="px-5 py-3.5 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky left-0 bg-gray-50 z-10 border-r border-gray-100">
            Employee
          </div>
        )}
        {columns.map((column) => (
          <div
            key={column.key}
            className={cn(
              'py-3.5 text-center border-l border-gray-200',
              compact ? 'px-1' : 'px-4',
              column.isCurrent && 'bg-blue-300',
            )}
          >
            <span
              className={cn(
                'text-xs font-semibold tracking-wider',
                column.isCurrent ? 'text-brand' : 'text-gray-500',
              )}
            >
              {column.label}
            </span>
          </div>
        ))}
        {!showName && (
          <div className="px-2 py-3.5 text-center text-xs font-semibold text-gray-500 uppercase tracking-wider border-l border-gray-200">
            Total
          </div>
        )}
      </div>

      {employees.length === 0 ? (
        <div className="py-16 text-center text-sm text-gray-400">No employees found</div>
      ) : (
        employees.map((emp) => {
          const own = entries.filter((e) => e.employeeId === emp.id);
          const minutes = columns.map((column) =>
            totalMinutes(own.filter((e) => e.date.startsWith(column.key))),
          );
          const total = formatWorked(minutes.reduce((sum, m) => sum + m, 0));
          return (
            <div
              key={emp.id}
              className="grid border-t border-gray-100"
              style={{ gridTemplateColumns }}
            >
              {showName && (
                <div className="px-5 py-4 flex flex-col justify-center sticky left-0 bg-gray-50 z-10 border-r border-gray-100">
                  <span className="text-sm font-medium leading-snug text-gray-800">
                    {emp.firstName} {emp.lastName}
                  </span>
                  <span className="text-xs text-gray-400">Total {total}</span>
                </div>
              )}
              {columns.map((column, index) => {
                const className = cn(
                  'border-l border-gray-100 min-h-16 flex flex-col items-center justify-center gap-0.5 text-center',
                  compact ? 'text-xs' : 'text-sm',
                  minutes[index] ? 'font-medium text-gray-800' : 'text-gray-300',
                  column.isCurrent && 'bg-blue-100',
                );
                const locked = isCellLocked(emp.id, column.key);
                const content = (
                  <>
                    {formatWorked(minutes[index])}
                    {locked && <Lock className="w-3 h-3 text-gray-400" aria-hidden />}
                  </>
                );
                return minutes[index] ? (
                  <button
                    key={column.key}
                    type="button"
                    onClick={() => onOpenCell(emp.id, column.key)}
                    aria-label={`${emp.firstName} ${emp.lastName}, ${column.label}: ${formatWorked(minutes[index])}${locked ? ', locked' : ''}`}
                    className={cn(className, 'cursor-pointer hover:bg-blue-50')}
                  >
                    {content}
                  </button>
                ) : (
                  <div key={column.key} className={className} title={locked ? 'Locked' : undefined}>
                    {content}
                  </div>
                );
              })}
              {!showName && (
                <div className="border-l border-gray-200 bg-gray-50 flex items-center justify-center text-sm font-semibold text-gray-700">
                  {total}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
