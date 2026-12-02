'use client';

import { useState } from 'react';
import { DatePicker } from '@/components/atoms/DatePicker';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { WeekSelector } from '@/components/molecules/hr/scheduling/WeekSelector';
import { formatDateRange } from '@/lib/formatters';
import {
  formatTimesheetPeriod,
  getTimesheetColumns,
  periodRange,
  shiftTimesheetDate,
  TIMESHEET_PERIOD_UNIT,
} from '@/lib/timesheetPeriod';
import { toDateKey } from '@/lib/timesheetTime';

export type TimePeriodKind = 'weekly' | 'monthly' | 'custom';

export const TIME_PERIODS: { value: TimePeriodKind; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
];

/**
 * A period picked as a week or a month, stepped through as on the timesheet, or as custom dates.
 * The week and the month are kept apart, so switching between them doesn't lose your place.
 */
export function useTimePeriod(initial: TimePeriodKind = 'monthly') {
  const [today] = useState(() => new Date());
  const [kind, setKind] = useState<TimePeriodKind>(initial);
  const [weekDate, setWeekDate] = useState(today);
  const [monthDate, setMonthDate] = useState(today);
  const [customFrom, setCustomFrom] = useState(
    toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [customTo, setCustomTo] = useState(toDateKey(today));

  const range =
    kind === 'custom'
      ? { from: customFrom, to: customTo }
      : periodRange(getTimesheetColumns(kind, kind === 'weekly' ? weekDate : monthDate));
  const label = `${TIME_PERIODS.find((o) => o.value === kind)?.label} · ${formatDateRange(
    `${range.from}T12:00:00`,
    `${range.to}T12:00:00`,
  )}`;

  return {
    kind,
    setKind,
    weekDate,
    setWeekDate,
    monthDate,
    setMonthDate,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    range,
    label,
    /** Custom dates need both ends, the first not after the last. */
    valid: kind !== 'custom' || (!!customFrom && !!customTo && customFrom <= customTo),
  };
}

/** The period dropdown, and beside it the week or month selector, or the custom dates. */
export function TimePeriodFields({
  period,
  stacked = false,
}: {
  period: ReturnType<typeof useTimePeriod>;
  /** For a form: the week or month selector stays in the dropdown's row, the custom dates go below it. */
  stacked?: boolean;
}) {
  const { kind } = period;
  const date = kind === 'weekly' ? period.weekDate : period.monthDate;
  const step = (by: 1 | -1) =>
    kind === 'weekly'
      ? period.setWeekDate((d) => shiftTimesheetDate('weekly', d, by))
      : period.setMonthDate((d) => shiftTimesheetDate('monthly', d, by));

  if (stacked) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-end gap-4">
          <div className="w-40 shrink-0">
            <SearchSelect
              label="Period"
              size="sm"
              options={TIME_PERIODS}
              value={kind}
              onChange={(value) => value && period.setKind(value as TimePeriodKind)}
            />
          </div>
          {kind !== 'custom' && (
            <WeekSelector
              weekStart={date}
              onPrev={() => step(-1)}
              onNext={() => step(1)}
              unit={TIMESHEET_PERIOD_UNIT[kind]}
              label={formatTimesheetPeriod(kind, date)}
            />
          )}
        </div>
        {kind === 'custom' && (
          <div className="grid grid-cols-2 gap-4">
            <DatePicker
              label="From"
              size="sm"
              value={period.customFrom}
              onChange={period.setCustomFrom}
            />
            <DatePicker
              label="To"
              size="sm"
              value={period.customTo}
              onChange={period.setCustomTo}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="w-40">
        <SearchSelect
          label="Period"
          size="sm"
          options={TIME_PERIODS}
          value={kind}
          onChange={(value) => value && period.setKind(value as TimePeriodKind)}
        />
      </div>
      {kind !== 'custom' && (
        <WeekSelector
          weekStart={date}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          unit={TIMESHEET_PERIOD_UNIT[kind]}
          label={formatTimesheetPeriod(kind, date)}
        />
      )}
      {kind === 'custom' && (
        <>
          <div className="w-44">
            <DatePicker
              label="From"
              size="sm"
              value={period.customFrom}
              onChange={period.setCustomFrom}
            />
          </div>
          <div className="w-44">
            <DatePicker
              label="To"
              size="sm"
              value={period.customTo}
              onChange={period.setCustomTo}
            />
          </div>
        </>
      )}
    </>
  );
}
