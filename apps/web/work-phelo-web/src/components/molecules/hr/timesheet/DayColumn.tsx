'use client';

import { useEffect, useState } from 'react';
import { DayScale } from '@/lib/dayScale';
import { formatWorked, toMinutes, toTime } from '@/lib/timesheetTime';
import { cn } from '@/lib/utils';
import { TimeEntry } from '@/types/timesheet';

/** What a drag settles on, in minutes. */
const SNAP = 15;
/** The latest time a time field can hold. */
const LAST_MINUTE = 23 * 60 + 59;
/** How far the pointer moves before a press counts as a drag. */
const DRAG_THRESHOLD = 4;

interface Drag {
  /** Where the drag began, in pixels from the top of the column. */
  y: number;
  anchor: number;
  current: number;
  /** The free time around the start, which the selection stays within. */
  from: number;
  to: number;
  moved: boolean;
}

interface Props {
  scale: DayScale;
  /** This column's entries, which a selection can't cross. */
  entries: TimeEntry[];
  /** Given when time can be selected in this column by dragging. */
  onSelect?: (startTime: string, endTime: string) => void;
  children: React.ReactNode;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** One person's day on the calendar, where free time can be dragged over with a mouse or pen. */
export function DayColumn({ scale, entries, onSelect, children }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = !!drag;

  useEffect(() => {
    if (!dragging) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrag(null);
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [dragging]);

  const offset = (e: React.PointerEvent<HTMLDivElement>) =>
    e.clientY - e.currentTarget.getBoundingClientRect().top;

  const handleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // A finger drag scrolls the calendar, so it doesn't select.
    if (!onSelect || e.button !== 0 || e.pointerType === 'touch') return;
    const y = offset(e);
    const minute = scale.minuteAt(y);
    const spans = entries.map((x) => ({
      start: toMinutes(x.startTime),
      end: toMinutes(x.endTime),
    }));
    if (spans.some((s) => minute > s.start && minute < s.end)) return;
    const from = Math.max(0, ...spans.filter((s) => s.end <= minute).map((s) => s.end));
    const to = Math.min(LAST_MINUTE, ...spans.filter((s) => s.start >= minute).map((s) => s.start));
    const anchor = clamp(Math.floor(minute / SNAP) * SNAP, from, to);
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ y, anchor, current: anchor, from, to, moved: false });
  };

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const y = offset(e);
    const minute = scale.minuteAt(y);
    const round = minute >= drag.anchor ? Math.ceil : Math.floor;
    setDrag({
      ...drag,
      current: clamp(round(minute / SNAP) * SNAP, drag.from, drag.to),
      moved: drag.moved || Math.abs(y - drag.y) >= DRAG_THRESHOLD,
    });
  };

  const start = drag ? Math.min(drag.anchor, drag.current) : 0;
  const end = drag ? Math.max(drag.anchor, drag.current) : 0;
  const selected = !!drag?.moved && end > start;

  const handleUp = () => {
    if (selected) onSelect?.(toTime(start), toTime(end));
    setDrag(null);
  };

  return (
    <div
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={() => setDrag(null)}
      className={cn(
        'relative border-l border-gray-100',
        onSelect && 'cursor-crosshair select-none',
      )}
    >
      {children}
      {selected && (
        <div
          className="pointer-events-none absolute inset-x-1 z-10 overflow-hidden rounded-md border-2 border-dashed border-blue-500 bg-blue-500/15 px-2 text-xs font-semibold text-blue-900"
          style={{
            top: scale.positionOf(start),
            height: scale.positionOf(end) - scale.positionOf(start),
          }}
        >
          {toTime(start)} – {toTime(end)} ({formatWorked(end - start)})
        </div>
      )}
    </div>
  );
}
