import { Plus, SearchIcon } from 'lucide-react';
import { cardClass, cn, inputClass } from '@/lib/utils';
import { Button } from '@/components/atoms/Button';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { LockButton } from '@/components/molecules/hr/timesheet/LockButton';
import { TodayButton } from '@/components/molecules/hr/timesheet/TodayButton';
import { WeekSelector } from '@/components/molecules/hr/scheduling/WeekSelector';
import {
  formatTimesheetPeriod,
  TIMESHEET_PERIOD_LABEL,
  TIMESHEET_PERIOD_UNIT,
  TIMESHEET_SCOPES,
  TimesheetScope,
  TIMESHEET_VIEWS,
  TimesheetView,
} from '@/lib/timesheetPeriod';

interface Props {
  scope: TimesheetScope;
  onScopeChange: (scope: TimesheetScope) => void;
  /** Off for those who may only see their own time. */
  showScope: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  departmentId: string;
  onDepartmentChange: (id: string) => void;
  departments: { id: string; name: string }[];
  view: TimesheetView;
  onViewChange: (view: TimesheetView) => void;
  /** Any day within the period shown. */
  date: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: (today: Date) => void;
  onAddTime: () => void;
  /** Submitting your own time, shown at the end of the first row. */
  submit?: React.ReactNode;
  /** Locking the period shown; left out where it can't be locked from here. */
  lock?: { locked: boolean; disabled: boolean; onToggle: () => void };
}

export function TimesheetToolbar({
  scope,
  onScopeChange,
  showScope,
  search,
  onSearchChange,
  departmentId,
  onDepartmentChange,
  departments,
  view,
  onViewChange,
  date,
  onPrev,
  onNext,
  onToday,
  onAddTime,
  submit,
  lock,
}: Props) {
  return (
    <div className={cardClass('flex flex-col shrink-0 gap-2 px-4 py-2')}>
      {(showScope || submit) && (
        <div className="flex items-center flex-wrap gap-3 min-h-11">
          {showScope && (
            <SegmentedToggle value={scope} onChange={onScopeChange} options={TIMESHEET_SCOPES} />
          )}

          {/* Searching and filtering by department only apply across the organization. */}
          {scope === 'organization' && (
            <>
              <div className="relative flex-1 min-w-52 max-w-sm">
                <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 z-10 text-gray-400 w-4 h-4" />
                <input
                  type="text"
                  placeholder="Search employee..."
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className={inputClass(undefined, 'pl-9 pr-4 py-2')}
                />
              </div>

              <div className="w-44 shrink-0">
                <SearchSelect
                  placeholder="All Departments"
                  size="sm"
                  options={[
                    { value: '', label: 'All Departments' },
                    ...departments.map((d) => ({ value: d.id, label: d.name })),
                  ]}
                  value={departmentId}
                  onChange={onDepartmentChange}
                />
              </div>
            </>
          )}

          {submit && <div className="ml-auto">{submit}</div>}
        </div>
      )}

      {/* The period shown, and adding time to it. */}
      <div
        className={cn(
          'flex items-center flex-wrap gap-3',
          (showScope || submit) && 'border-t border-gray-100 pt-2',
        )}
      >
        <SegmentedToggle value={view} onChange={onViewChange} options={TIMESHEET_VIEWS} />

        <WeekSelector
          weekStart={date}
          onPrev={onPrev}
          onNext={onNext}
          unit={TIMESHEET_PERIOD_UNIT[view]}
          label={formatTimesheetPeriod(view, date)}
        />

        <TodayButton view={view} date={date} onToday={onToday} />

        <div className="flex flex-wrap items-center gap-3 ml-auto">
          {lock && (
            <LockButton
              locked={lock.locked}
              what={TIMESHEET_PERIOD_LABEL[view]}
              disabled={lock.disabled}
              onClick={lock.onToggle}
            />
          )}
          <Button className="gap-1.5" onClick={onAddTime}>
            <Plus className="w-4 h-4" />
            Add Time
          </Button>
        </div>
      </div>
    </div>
  );
}
