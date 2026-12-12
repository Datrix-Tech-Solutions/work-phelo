import type { ChartResult, ChartType, ReportBlock } from '@/types/reports';

/**
 * Where the charts of a report sit. A row has up to four places, each at least 22rem wide, and
 * a chart takes 1, 1.5 or 2 of them. The grid has two columns to a place, so that one and a half
 * is a whole number. Charts flow in their saved order and keep their size, so a row can end with
 * a gap.
 */

export type Places = 1 | 1.5 | 2;

/** The most bars, or points along a line, that fit in one place and in one and a half. */
const ONE_PLACE_MAX = 6;
const WIDER_PLACE_MAX = 12;

/** Scatters always take two places and pies one. Upright bars, lines and areas widen with what
 * is along their bottom axis. Horizontal bars stay at one place and grow taller instead. */
export function chartPlaces(chartType: ChartType | undefined, result: ChartResult | null): Places {
  if (chartType === 'SCATTER') return 2;
  if (chartType === 'KPI') return 1;
  if (!result || chartType === 'PIE' || chartType === 'DONUT' || chartType === 'BAR_HORIZONTAL') {
    return 1;
  }
  const count =
    result.rows.length *
    (chartType === 'BAR' || chartType === 'COMBO' ? result.measures.length : 1);
  if (count <= ONE_PLACE_MAX) return 1;
  return count <= WIDER_PLACE_MAX ? 1.5 : 2;
}

/**
 * How many grid columns an analysis covers. A table or summary always takes the whole row. A
 * chart takes the width its type and size suggest, unless its own size has been set.
 */
export function analysisSpan(block: ReportBlock, result: ChartResult | null, columns: number) {
  if (!block.chartType) return columns;
  const places = block.layout?.places ?? chartPlaces(block.chartType, result);
  return chartSpan(places, columns);
}

/** Grid columns for a width in pixels: the places, 22rem each, plus the 0.75rem gaps. */
export function gridColumns(width: number) {
  if (width >= 1444) return 8;
  if (width >= 1080) return 6;
  if (width >= 716) return 4;
  return 2;
}

/** How many grid columns a chart covers. Where only two places fit, 1.5 takes the whole row. */
export function chartSpan(places: Places, columns: number) {
  if (places === 1) return 2;
  if (places === 1.5 && columns >= 6) return 3;
  return Math.min(4, columns);
}

export interface GridSlot {
  /** Zero-based. */
  row: number;
  column: number;
  span: number;
}

/** Space no chart covers. A chart dropped here goes to `insertAt` in the order. */
export interface GridGap extends GridSlot {
  insertAt: number;
}

/**
 * Places charts of the given spans in order, and lists the space left at the end of each row.
 * When the last row is full, an empty row follows it so a chart can still be moved to the end.
 */
export function layoutCharts(spans: number[], columns: number) {
  const slots: GridSlot[] = [];
  const gaps: GridGap[] = [];
  let row = 0;
  let column = 0;

  spans.forEach((span, index) => {
    if (column + span > columns) {
      if (column < columns) {
        gaps.push({ row, column, span: columns - column, insertAt: index });
      }
      row += 1;
      column = 0;
    }
    slots.push({ row, column, span });
    column += span;
  });

  if (spans.length > 0) {
    const full = column >= columns;
    gaps.push({
      row: full ? row + 1 : row,
      column: full ? 0 : column,
      span: full ? columns : columns - column,
      insertAt: spans.length,
    });
  }

  return { slots, gaps };
}

/** Two charts can trade places only when they are the same size. */
export const canSwap = (spans: number[], from: number, to: number) =>
  from !== to && spans[from] === spans[to];

/** A chart can move into a gap it fits in, unless that would leave the order as it was. */
export const canMoveToGap = (spans: number[], from: number, gap: GridGap) =>
  spans[from] <= gap.span && gap.insertAt !== from && gap.insertAt !== from + 1;

/** Charts side by side in one row, from `start` for `count` places in the order. */
export interface ChartRun {
  start: number;
  count: number;
}

/** The runs of two or more smaller charts that together are exactly as wide as the chart at
 * `from`, so that it can trade places with all of them at once. */
export function swapRuns(spans: number[], slots: GridSlot[], from: number): ChartRun[] {
  const runs: ChartRun[] = [];
  for (let start = 0; start < spans.length; start += 1) {
    let total = 0;
    for (let end = start; end < spans.length; end += 1) {
      if (end === from || slots[end].row !== slots[start].row) break;
      total += spans[end];
      if (total < spans[from]) continue;
      if (total === spans[from] && end > start) runs.push({ start, count: end - start + 1 });
      break;
    }
  }
  return runs;
}

/** Trades one item with a run of neighbours. The run keeps its order and the rest don't move. */
export function swapWithRun<T>(items: T[], from: number, { start, count }: ChartRun) {
  const run = items.slice(start, start + count);
  const [first, second] =
    from < start
      ? [
          { at: from, length: 1, put: run },
          { at: start, length: count, put: [items[from]] },
        ]
      : [
          { at: start, length: count, put: [items[from]] },
          { at: from, length: 1, put: run },
        ];
  return [
    ...items.slice(0, first.at),
    ...first.put,
    ...items.slice(first.at + first.length, second.at),
    ...second.put,
    ...items.slice(second.at + second.length),
  ];
}

export function swapItems<T>(items: T[], from: number, to: number) {
  const next = [...items];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** `insertAt` counts positions before the item is taken out. Later items move up. */
export function moveItem<T>(items: T[], from: number, insertAt: number) {
  const next = items.filter((_, index) => index !== from);
  next.splice(from < insertAt ? insertAt - 1 : insertAt, 0, items[from]);
  return next;
}
