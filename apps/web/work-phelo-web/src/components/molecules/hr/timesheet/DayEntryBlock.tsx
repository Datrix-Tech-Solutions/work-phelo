'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartTooltip } from '@/components/molecules/shared/ChartTooltip';
import { formatWorked, workedMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

/** The space left under a block, so back-to-back entries stay apart. */
const GAP = 2;
/** The least an entry's time must take up on the calendar for its three lines to fit. */
export const MIN_ENTRY_SPACE = 48 + GAP;
/** Room the tooltip needs from the edges of the screen. */
const TOOLTIP_HALF_WIDTH = 140;
const TOOLTIP_MIN_TOP = 110;

interface Props {
  entry: TimeEntry;
  projectName: string;
  /** Where its start and end times sit on the calendar. */
  top: number;
  bottom: number;
  onOpen: () => void;
}

/** One entry on the day's calendar: everything about it on hover, and opened by clicking it. */
export function DayEntryBlock({ entry, projectName, top, bottom, onOpen }: Props) {
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const minutes = workedMinutes(entry);
  const time = `${entry.startTime} – ${entry.endTime}`;
  const duration = formatWorked(minutes);

  const showAt = (x: number, y: number) =>
    setPointer({
      x: Math.min(Math.max(x, TOOLTIP_HALF_WIDTH), window.innerWidth - TOOLTIP_HALF_WIDTH),
      y: Math.max(y - 10, TOOLTIP_MIN_TOP),
    });

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        setPointer(null);
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        setPointer(null);
        onOpen();
      }}
      aria-label={[projectName, `${time} (${duration})`, entry.activity].filter(Boolean).join(', ')}
      onMouseMove={(e) => showAt(e.clientX, e.clientY)}
      onMouseLeave={() => setPointer(null)}
      onFocus={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        showAt(box.left + box.width / 2, box.top);
      }}
      onBlur={() => setPointer(null)}
      className="absolute inset-x-1 cursor-pointer overflow-hidden rounded-md border-l-4 border-blue-500 bg-blue-50 px-2 text-xs leading-tight text-blue-900 hover:bg-blue-100"
      style={{ top, height: bottom - top - GAP }}
    >
      <p className="truncate font-semibold">{projectName}</p>
      <p className="truncate">
        {time} ({duration})
      </p>
      <p className="truncate">{entry.activity}</p>

      {/* On the page body, so the scrolling calendar can't cut it off. */}
      {pointer &&
        createPortal(
          <div className="fixed z-50" style={{ left: pointer.x, top: pointer.y }}>
            <ChartTooltip
              title={projectName}
              rows={[
                { label: 'Time', value: time },
                { label: 'Duration', value: duration },
                { label: 'Activity', value: entry.activity || '—' },
              ]}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
