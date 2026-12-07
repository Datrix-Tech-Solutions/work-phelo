'use client';

import { useState } from 'react';
import { toDateKey } from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';
import type { LeaveRequest } from '@/types/hr';

/** A month can start on any weekday, so a row needs up to six blank days before 31. */
const COLUMNS = 37;
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
/** Bars stacked in a month before the rest are only counted. */
const MAX_LANES = 3;
const GRID_COLUMNS = `7rem repeat(${COLUMNS}, minmax(1.75rem, 1fr))`;

interface Props {
  year: number;
  requests: LeaveRequest[];
  chipClass: Partial<Record<LeaveRequest['status'], string>>;
  onOpenRequest: (request: LeaveRequest) => void;
  onOpenMonth: (month: Date) => void;
  /** Holiday names by date (YYYY-MM-DD) */
  holidayNames: Map<string, string>;
}

interface Bar {
  request: LeaveRequest;
  from: number;
  to: number;
  lane: number;
}

/** The part of each request falling in a month, stacked so that bars never overlap. */
function getBars(requests: LeaveRequest[], monthKey: string, dayCount: number): Bar[] {
  const laneEnds: number[] = [];
  return requests
    .filter((r) => r.startDate.slice(0, 7) <= monthKey && monthKey <= r.endDate.slice(0, 7))
    .map((request) => ({
      request,
      // Read from the date text, so a time zone can't move leave to another day.
      from: request.startDate.startsWith(monthKey) ? Number(request.startDate.slice(8, 10)) : 1,
      to: request.endDate.startsWith(monthKey) ? Number(request.endDate.slice(8, 10)) : dayCount,
    }))
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .map((bar) => {
      const free = laneEnds.findIndex((end) => end < bar.from);
      const lane = free === -1 ? laneEnds.length : free;
      laneEnds[lane] = bar.to;
      return { ...bar, lane };
    });
}

/** A year as a planner: a row per month, days lined up by weekday, leave drawn as bars. */
export function LeaveYearView({
  year,
  requests,
  chipClass,
  onOpenRequest,
  onOpenMonth,
  holidayNames,
}: Props) {
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const today = toDateKey(new Date());

  return (
    <div className="overflow-x-auto border-t border-gray-200">
      <div className="min-w-280">
        <div
          className="grid border-b border-gray-200 bg-gray-50"
          style={{ gridTemplateColumns: GRID_COLUMNS }}
        >
          <span />
          {Array.from({ length: COLUMNS }, (_, i) => (
            <span
              key={i}
              className={cn(
                'py-2 text-center text-xs font-semibold text-gray-500',
                (i % 7 === 0 || i % 7 === 6) && 'border-x border-slate-200 bg-slate-100/70',
              )}
            >
              {WEEKDAY_LETTERS[i % 7]}
            </span>
          ))}
        </div>

        {Array.from({ length: 12 }, (_, index) => {
          const month = new Date(year, index, 1);
          const monthKey = toDateKey(month).slice(0, 7);
          const offset = month.getDay();
          const dayCount = new Date(year, index + 1, 0).getDate();
          const name = month.toLocaleDateString('en-US', { month: 'long' });

          const bars = getBars(requests, monthKey, dayCount);
          const expanded = expandedMonth === monthKey;
          const visible = expanded ? bars : bars.filter((b) => b.lane < MAX_LANES);
          const hidden = bars.length - visible.length;
          const laneCount = visible.reduce((most, b) => Math.max(most, b.lane + 1), 0);
          // The day numbers, the bars (never fewer than two rows' room) and a little space.
          const rows = Math.max(laneCount, 2);

          return (
            <div
              key={monthKey}
              className="grid border-b border-gray-200"
              style={{
                gridTemplateColumns: GRID_COLUMNS,
                gridTemplateRows: `1.75rem repeat(${rows}, 1.5rem) 0.25rem`,
              }}
            >
              <div
                className="flex flex-col items-start gap-0.5 px-3 py-1.5"
                style={{ gridColumn: 1, gridRow: `1 / span ${rows + 2}` }}
              >
                <button
                  type="button"
                  onClick={() => onOpenMonth(month)}
                  className="text-sm font-medium text-gray-700 hover:text-brand"
                >
                  {name}
                </button>
                {(hidden > 0 || (expanded && laneCount > MAX_LANES)) && (
                  <button
                    type="button"
                    onClick={() => setExpandedMonth(expanded ? null : monthKey)}
                    className="text-xs text-gray-500 hover:text-gray-800"
                  >
                    {expanded ? 'Show less' : `+${hidden} more`}
                  </button>
                )}
              </div>

              {Array.from({ length: COLUMNS }, (_, i) => {
                const day = i - offset + 1;
                const inMonth = day >= 1 && day <= dayCount;
                const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
                const isToday = inMonth && dateKey === today;
                const holiday = inMonth ? holidayNames.get(dateKey) : undefined;
                const isWeekend = i % 7 === 0 || i % 7 === 6;
                return (
                  <div
                    key={i}
                    style={{ gridColumn: i + 2, gridRow: `1 / span ${rows + 2}` }}
                    className={cn(
                      'border-l border-gray-100 pt-1 text-center text-xs',
                      // Outlines the weekend, whatever the day's own shading.
                      isWeekend && 'border-x border-x-slate-200',
                      holiday && 'group relative',
                      !inMonth
                        ? 'bg-gray-100'
                        : isToday
                          ? 'bg-blue-100 font-semibold text-brand'
                          : holiday
                            ? 'bg-purple-100 font-semibold text-purple-700'
                            : isWeekend
                              ? 'bg-slate-100/70 text-slate-500'
                              : 'text-gray-600',
                    )}
                  >
                    {inMonth && day}
                    {holiday && (
                      <span
                        role="tooltip"
                        className={cn(
                          'pointer-events-none absolute top-6 z-10 hidden whitespace-nowrap rounded-md bg-purple-700 px-2 py-1 text-xs font-medium text-white shadow-lg group-hover:block',
                          // Near the right edge it opens leftwards, so it isn't cut off.
                          i > COLUMNS - 8 ? 'right-0' : 'left-1/2 -translate-x-1/2',
                        )}
                      >
                        {holiday}
                      </span>
                    )}
                  </div>
                );
              })}

              {visible.map(({ request, from, to, lane }) => (
                <button
                  key={request.id}
                  type="button"
                  onClick={() => onOpenRequest(request)}
                  title={`${request.employeeName} · ${request.leaveTypeName}`}
                  style={{
                    gridColumn: `${offset + from + 1} / ${offset + to + 2}`,
                    gridRow: lane + 2,
                  }}
                  className={cn(
                    'z-1 mx-px my-0.5 truncate rounded-md border px-1.5 text-left text-xs font-medium transition-colors',
                    chipClass[request.status],
                  )}
                >
                  {request.employeeName}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
