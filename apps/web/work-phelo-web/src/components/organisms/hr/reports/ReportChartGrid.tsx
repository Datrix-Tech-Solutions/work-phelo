'use client';

import { ReactNode, useState } from 'react';
import {
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { useQueries } from '@tanstack/react-query';
import { GripHorizontal } from 'lucide-react';
import { ReportChartBlock } from '@/components/organisms/hr/reports/ReportChartBlock';
import { runReportBlockQuery } from '@/hooks/hr/useReports';
import { useElementSize } from '@/hooks/useElementSize';
import {
  GridSlot,
  canMoveToGap,
  canSwap,
  chartPlaces,
  chartSpan,
  gridColumns,
  layoutCharts,
  moveItem,
  swapItems,
} from '@/lib/hr/chartLayout';
import { CHART_TYPE_LABELS } from '@/lib/hr/reportBuilder';
import { cn } from '@/lib/utils';
import { ReportBlock, ReportPeriod } from '@/types/reports';

// Blocks have no ids of their own. A chart keeps one while it is moved around.
const blockIds = new WeakMap<ReportBlock, string>();
let lastBlockId = 0;
const blockId = (block: ReportBlock) => {
  let id = blockIds.get(block);
  if (!id) {
    lastBlockId += 1;
    id = `chart-${lastBlockId}`;
    blockIds.set(block, id);
  }
  return id;
};

// The pointer decides the target; dragging by keyboard has none, so overlap is used.
const collision: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args);

const gridPosition = ({ row, column, span }: GridSlot) => ({
  gridColumn: `${column + 1} / span ${span}`,
  gridRow: row + 1,
});

const TARGET_RING = 'outline-2 outline-dashed outline-(--module-btn-bg,var(--color-brand))';

interface ChartCellProps {
  id: string;
  index: number;
  slot: GridSlot;
  title: string;
  movable: boolean;
  /** Whether the chart being dragged may be dropped here. Null when nothing is dragged. */
  accepts: boolean | null;
  isDragged: boolean;
  children: ReactNode;
}

function ChartCell({
  id,
  index,
  slot,
  title,
  movable,
  accepts,
  isDragged,
  children,
}: ChartCellProps) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    setActivatorNodeRef,
  } = useDraggable({ id, data: { index }, disabled: !movable });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id,
    data: { index },
    disabled: !accepts,
  });

  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      style={gridPosition(slot)}
      className={cn(
        'group relative min-w-0 rounded-xl',
        accepts && TARGET_RING,
        accepts && isOver && 'outline-solid',
        accepts === false && !isDragged && 'opacity-40',
        isDragged && 'opacity-60',
      )}
    >
      {children}
      {movable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          aria-label={`Move ${title}`}
          className="absolute top-0 left-1/2 z-30 -translate-x-1/2 cursor-grab touch-none px-3 text-gray-400 opacity-50 group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripHorizontal className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

/** The space at the end of a row, shown while a chart that fits in it is being dragged. */
function GapCell({ id, insertAt, slot }: { id: string; insertAt: number; slot: GridSlot }) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { insertAt } });

  return (
    <div
      ref={setNodeRef}
      style={gridPosition(slot)}
      className={cn(
        'flex min-h-16 items-center justify-center self-stretch rounded-xl text-xs text-gray-500',
        TARGET_RING,
        isOver && 'bg-gray-100 outline-solid',
      )}
    >
      Move here
    </div>
  );
}

interface ReportChartGridProps {
  blocks: ReportBlock[];
  period: ReportPeriod;
  onReorder: (blocks: ReportBlock[]) => void;
}

/**
 * A report's charts, laid out in places. A chart can be dragged onto another of the same size,
 * which swaps them, or into space big enough for it.
 */
export function ReportChartGrid({ blocks, period, onReorder }: ReportChartGridProps) {
  const [gridRef, { width }] = useElementSize<HTMLDivElement>();
  const [dragged, setDragged] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  // The same queries the cards use, so each chart is still fetched only once.
  const results = useQueries({
    queries: blocks.map((block) => runReportBlockQuery('CHART', block, period)),
  });

  const columns = gridColumns(width);
  const spans = blocks.map((block, index) => {
    const data = results[index]?.data;
    const result = data?.type === 'CHART' ? data : null;
    return chartSpan(chartPlaces(result?.chartType ?? block.chartType, result), columns);
  });
  const { slots, gaps } = layoutCharts(spans, columns);

  const title = (index: number) => blocks[index]?.title || `Chart ${index + 1}`;

  const drop = ({ over }: DragEndEvent) => {
    setDragged(null);
    const target = over?.data.current as { index?: number; insertAt?: number } | undefined;
    if (dragged === null || !target) return;
    if (target.index !== undefined) {
      if (canSwap(spans, dragged, target.index)) {
        onReorder(swapItems(blocks, dragged, target.index));
      }
    } else if (target.insertAt !== undefined) {
      onReorder(moveItem(blocks, dragged, target.insertAt));
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={({ active }) => setDragged(active.data.current?.index ?? null)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={drop}
    >
      <div
        ref={gridRef}
        className="grid items-start gap-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {blocks.map((block, index) => (
          <ChartCell
            key={blockId(block)}
            id={blockId(block)}
            index={index}
            slot={slots[index]}
            title={title(index)}
            movable={blocks.length > 1}
            accepts={dragged === null ? null : canSwap(spans, dragged, index)}
            isDragged={dragged === index}
          >
            <ReportChartBlock block={block} period={period} fallbackTitle={`Chart ${index + 1}`} />
          </ChartCell>
        ))}
        {dragged !== null &&
          gaps
            .filter((gap) => canMoveToGap(spans, dragged, gap))
            .map((gap) => (
              <GapCell
                key={gap.insertAt}
                id={`gap-${gap.insertAt}`}
                insertAt={gap.insertAt}
                slot={gap}
              />
            ))}
      </div>

      <DragOverlay>
        {dragged !== null && (
          <div className="w-max rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-900 shadow-lg">
            {title(dragged)}
            <span className="ml-2 text-xs font-normal text-gray-500">
              {CHART_TYPE_LABELS[blocks[dragged].chartType ?? 'BAR']}
            </span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
