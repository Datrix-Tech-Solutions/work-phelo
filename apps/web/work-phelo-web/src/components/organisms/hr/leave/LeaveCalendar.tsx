'use client';

import { useMemo, useState } from 'react';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { LeaveYearView } from '@/components/organisms/hr/leave/LeaveYearView';
import { TodayButton } from '@/components/molecules/hr/timesheet/TodayButton';
import { addDays, getSundayOf, WEEKDAYS } from '@/components/molecules/hr/scheduling/WeekSelector';
import { MonthSelector } from '@/components/molecules/hr/leave/MonthSelector';
import { usePublicHolidays } from '@/hooks/hr/usePublicHolidays';
import { toDateKey } from '@/lib/timesheetTime';
import { cardClass, cn } from '@/lib/utils';
import type { LeaveRequest } from '@/types/hr';

const DAYS_IN_WEEK = 7;
/** People named in a day before the rest are only counted. */
const MAX_SHOWN = 3;
/** Only leave that is happening or may happen; rejected and cancelled stay in the table. */
const CHIP_CLASS: Partial<Record<LeaveRequest['status'], string>> = {
  APPROVED: 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100',
  PENDING: 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100',
};

/** The year view's pale weekend shade, solid so the grey grid behind can't deepen it. */
const WEEKEND_BG = 'bg-[color-mix(in_oklab,var(--color-slate-100)_70%,white)]';

type CalendarView = 'monthly' | 'yearly';

const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

interface Props {
  requests: LeaveRequest[];
  onOpenRequest: (request: LeaveRequest) => void;
}

/** The weeks, Sunday first, that cover the month. */
function getCalendarDays(month: Date): Date[] {
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks = Math.ceil((month.getDay() + last.getDate()) / DAYS_IN_WEEK);
  const start = getSundayOf(month);
  return Array.from({ length: weeks * DAYS_IN_WEEK }, (_, i) => addDays(start, i));
}

function firstOfMonth(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

/** How much leave touches a month (YYYY-MM) or year (YYYY); leave over two counts in both. */
function summarisePeriod(requests: LeaveRequest[], key: string) {
  const within = requests.filter(
    (r) => r.startDate.slice(0, key.length) <= key && key <= r.endDate.slice(0, key.length),
  );
  const approved = within.filter((r) => r.status === 'APPROVED').length;
  const pending = within.length - approved;
  const parts = [approved && `${approved} approved`, pending && `${pending} pending`];
  return parts.filter(Boolean).join(' · ') || 'No leave';
}

/** Everyone's leave by month or year. A month shows it on each day from its start date to its end date. */
export function LeaveCalendar({ requests, onOpenRequest }: Props) {
  const [month, setMonth] = useState(() => firstOfMonth(new Date()));
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>('monthly');

  const shown = useMemo(() => requests.filter((r) => CHIP_CLASS[r.status]), [requests]);
  const today = toDateKey(new Date());

  const { data: holidays } = usePublicHolidays(month.getFullYear());
  /** Holiday names by the day they are observed, as that is the day taken off. */
  const holidayNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const holiday of holidays ?? []) {
      const key = (holiday.observedDate ?? holiday.date).slice(0, 10);
      const existing = names.get(key);
      names.set(key, existing ? `${existing}, ${holiday.name}` : holiday.name);
    }
    return names;
  }, [holidays]);

  return (
    <div className={cardClass('flex flex-col overflow-hidden')}>
      <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5">
        <div className="flex items-center flex-wrap gap-3">
          <SegmentedToggle value={view} onChange={setView} options={VIEWS} />
          <MonthSelector
            month={month}
            onChange={setMonth}
            unit={view === 'yearly' ? 'year' : 'month'}
            describePeriod={(key) => summarisePeriod(shown, key)}
          />
          <TodayButton
            view={view}
            date={month}
            onToday={(today) => setMonth(firstOfMonth(today))}
          />
        </div>
        <div className="flex items-center gap-4 text-xs text-gray-500">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-green-500" /> Approved
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Pending
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-purple-400" /> Holiday
          </span>
        </div>
      </div>

      {view === 'yearly' ? (
        <LeaveYearView
          year={month.getFullYear()}
          requests={shown}
          chipClass={CHIP_CLASS}
          holidayNames={holidayNames}
          onOpenRequest={onOpenRequest}
          onOpenMonth={(opened) => {
            setMonth(opened);
            setView('monthly');
          }}
        />
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-140">
            <div className="grid grid-cols-7 bg-gray-50 border-y border-gray-200">
              {WEEKDAYS.map(({ label }, i) => (
                <div
                  key={label}
                  className={cn(
                    'py-3 text-center text-xs font-semibold tracking-wider text-gray-500 border-l border-gray-200 first:border-l-0',
                    // Sunday is the first column and Saturday the last.
                    (i === 0 || i === DAYS_IN_WEEK - 1) &&
                      'border-x border-slate-200 bg-slate-100/70',
                  )}
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 auto-rows-[minmax(7rem,auto)] gap-px bg-gray-100">
              {getCalendarDays(month).map((day) => {
                const key = toDateKey(day);
                const inMonth = day.getMonth() === month.getMonth();
                // Compared as date text, so a time zone can't move leave to another day.
                const onLeave = inMonth
                  ? shown.filter(
                      (r) => r.startDate.slice(0, 10) <= key && key <= r.endDate.slice(0, 10),
                    )
                  : [];
                const holiday = inMonth ? holidayNames.get(key) : undefined;
                const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                const expanded = expandedDay === key;
                const visible = expanded ? onLeave : onLeave.slice(0, MAX_SHOWN);

                return (
                  <div
                    key={key}
                    className={cn(
                      'flex min-w-0 flex-col gap-1 p-1.5',
                      isWeekend && 'border-x border-slate-200',
                      !inMonth
                        ? 'bg-gray-50'
                        : key === today
                          ? 'bg-blue-100'
                          : holiday
                            ? 'bg-purple-50'
                            : isWeekend
                              ? WEEKEND_BG
                              : 'bg-white',
                    )}
                  >
                    <span
                      className={cn(
                        'text-xs font-semibold',
                        !inMonth ? 'text-gray-300' : key === today ? 'text-brand' : 'text-gray-600',
                      )}
                    >
                      {day.getDate()}
                    </span>
                    {holiday && (
                      <span
                        title={holiday}
                        className="w-full truncate rounded bg-purple-100 px-1.5 py-0.5 text-xs font-semibold text-purple-700"
                      >
                        {holiday}
                      </span>
                    )}
                    {visible.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onOpenRequest(r)}
                        title={`${r.employeeName} · ${r.leaveTypeName}`}
                        className={cn(
                          'w-full truncate rounded border px-1.5 py-0.5 text-left text-xs font-medium transition-colors',
                          CHIP_CLASS[r.status],
                        )}
                      >
                        {r.employeeName}
                      </button>
                    ))}
                    {onLeave.length > MAX_SHOWN && (
                      <button
                        type="button"
                        onClick={() => setExpandedDay(expanded ? null : key)}
                        className="text-left text-xs text-gray-500 hover:text-gray-800"
                      >
                        {expanded ? 'Show less' : `+${onLeave.length - MAX_SHOWN} more`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
