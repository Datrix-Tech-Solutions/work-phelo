import { toMinutes } from '@/lib/timesheetTime';

interface TimeRange {
  startTime: string;
  endTime: string;
}

/**
 * Where each time of day sits on a calendar whose hours are `hourHeight` tall, but stretch where
 * needed so that every range is at least `minHeight` tall. Converts between minutes after midnight
 * and positions. Times with nothing short in them keep the default height.
 */
export function createDayScale(ranges: TimeRange[], hourHeight: number, minHeight: number) {
  const spans = ranges
    .map((r) => ({ start: toMinutes(r.startTime), end: toMinutes(r.endTime) }))
    .filter((s) => s.end > s.start);

  // The day cut wherever an hour or a range begins or ends.
  const points = [
    ...new Set([
      ...Array.from({ length: 25 }, (_, hour) => hour * 60),
      ...spans.flatMap((s) => [s.start, s.end]),
    ]),
  ].sort((a, b) => a - b);
  const heights = points.slice(1).map((end, i) => ((end - points[i]) / 60) * hourHeight);

  // Shortest first: stretching one often makes the longer ones around it tall enough.
  for (const span of [...spans].sort((a, b) => a.end - a.start - (b.end - b.start))) {
    const first = points.indexOf(span.start);
    const last = points.indexOf(span.end);
    const height = heights.slice(first, last).reduce((sum, h) => sum + h, 0);
    if (height >= minHeight) continue;
    for (let i = first; i < last; i += 1) heights[i] *= minHeight / height;
  }

  const tops = heights.reduce((list, h) => [...list, list[list.length - 1] + h], [0]);

  /** The value in `to` matching `value` in `from`, in proportion within its segment. */
  const convert = (value: number, from: number[], to: number[]) => {
    const next = from.findIndex((v) => v >= value);
    if (next <= 0) return next === 0 ? to[0] : to[to.length - 1];
    const share = (value - from[next - 1]) / (from[next] - from[next - 1]);
    return to[next - 1] + share * (to[next] - to[next - 1]);
  };

  return {
    positionOf: (minute: number) => convert(minute, points, tops),
    minuteAt: (position: number) => convert(position, tops, points),
  };
}

export type DayScale = ReturnType<typeof createDayScale>;
