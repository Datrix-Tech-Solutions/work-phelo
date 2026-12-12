'use client';

import { useState } from 'react';
import { BarPlot } from '@mui/x-charts/BarChart';
import { ChartsGrid } from '@mui/x-charts/ChartsGrid';
import { ChartsXAxis } from '@mui/x-charts/ChartsXAxis';
import { ChartsYAxis } from '@mui/x-charts/ChartsYAxis';
import { ChartsContainer } from '@mui/x-charts/ChartsContainer';
import { LinePlot, MarkPlot } from '@mui/x-charts/LineChart';
import { Skeleton } from '@/components/atoms/Skeleton';
import { bucketTooltip, ChartTooltip } from '@/components/molecules/shared/ChartTooltip';
import { useElementSize } from '@/hooks/useElementSize';
import { cardClass, chartCardHoverClass, cn } from '@/lib/utils';

export interface ComboSeries {
  label: string;
  color: string;
  data: (number | null)[];
  valueFormatter?: (value: number | null) => string;
}

interface PeriodComboChartProps {
  title: string;
  subtitle: string;
  buckets: { label: string; detail?: string }[];
  /** The first series is drawn as bars, every other one as a line. */
  series: ComboSeries[];
  isLoading?: boolean;
  isError?: boolean;
  errorText?: string;
  emptyText?: string;
  axisFormatter?: (value: number) => string;
  className?: string;
}

const AXIS_WIDTH = 48;
const MARGIN_RIGHT = 8;
const MARGIN_TOP = 8;
const BOTTOM_AXIS_HEIGHT = 25;

/** Bars for the first measure and lines for the rest, over the same groups, in a dashboard card. */
export function PeriodComboChart({
  title,
  subtitle,
  buckets,
  series,
  isLoading,
  isError,
  errorText = 'Could not be loaded.',
  emptyText = 'Nothing in this range.',
  axisFormatter = String,
  className,
}: PeriodComboChartProps) {
  const [plotRef, plotSize] = useElementSize<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);
  const isEmpty = !isLoading && series.every((s) => s.data.every((value) => !value));
  const text = { fontSize: 11, fill: 'var(--color-gray-700)' };

  return (
    <div
      className={cn(
        cardClass('relative hover:z-20 flex flex-col gap-2 p-3 h-60', 'glass'),
        chartCardHoverClass,
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <span className="text-xs text-gray-400">{subtitle}</span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-gray-600">
          {series.map((s, i) => (
            <span key={s.label} className="flex items-center gap-1">
              <span
                className={cn('h-2 w-2', i === 0 ? 'rounded-sm' : 'rounded-full')}
                style={{ background: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      <div
        ref={plotRef}
        className="relative flex-1 min-h-0"
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const inner = box.width - AXIS_WIDTH - MARGIN_RIGHT;
          const at = event.clientX - box.left - AXIS_WIDTH;
          if (buckets.length === 0 || inner <= 0 || at < 0 || at > inner) return setHovered(null);
          setHovered(Math.min(buckets.length - 1, Math.floor((at / inner) * buckets.length)));
        }}
        onMouseLeave={() => setHovered(null)}
      >
        {isLoading ? (
          <Skeleton className="h-full w-full" />
        ) : isError ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            {errorText}
          </div>
        ) : isEmpty ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            {emptyText}
          </div>
        ) : (
          plotSize.width > 0 &&
          plotSize.height > 0 && (
            <ChartsContainer
              width={plotSize.width}
              height={plotSize.height}
              series={series.map((s, i) =>
                i === 0
                  ? {
                      type: 'bar' as const,
                      id: String(i),
                      data: s.data,
                      label: s.label,
                      color: s.color,
                      valueFormatter: s.valueFormatter,
                    }
                  : {
                      type: 'line' as const,
                      id: String(i),
                      data: s.data,
                      label: s.label,
                      color: s.color,
                      valueFormatter: s.valueFormatter,
                      curve: 'monotoneX' as const,
                    },
              )}
              xAxis={[
                {
                  data: buckets.map((b) => b.label),
                  scaleType: 'band',
                  disableLine: true,
                  disableTicks: true,
                  categoryGapRatio: 0.35,
                  tickLabelStyle: text,
                  height: BOTTOM_AXIS_HEIGHT,
                },
              ]}
              yAxis={[
                {
                  disableLine: true,
                  disableTicks: true,
                  width: AXIS_WIDTH,
                  valueFormatter: (value: number) => axisFormatter(value),
                  tickLabelStyle: { fontSize: 10, fill: 'var(--color-gray-500)' },
                },
              ]}
              margin={{ left: 0, right: MARGIN_RIGHT, top: MARGIN_TOP, bottom: 0 }}
              sx={{
                '& .MuiChartsGrid-line': {
                  stroke: 'var(--color-gray-200)',
                  strokeDasharray: '3 3',
                },
                '& .MuiBarElement-root': { rx: 3, ry: 3 },
                '& .MuiLineElement-root': { strokeWidth: 2 },
              }}
            >
              <ChartsGrid horizontal />
              <BarPlot />
              <LinePlot />
              <MarkPlot />
              <ChartsXAxis />
              <ChartsYAxis />
            </ChartsContainer>
          )
        )}

        {!isLoading && !isError && !isEmpty && hovered !== null && buckets[hovered] && (
          <ChartTooltip
            {...bucketTooltip(buckets[hovered].detail ?? buckets[hovered].label, series, hovered)}
            className="-top-1"
            style={{
              left: `calc(${AXIS_WIDTH}px + (100% - ${AXIS_WIDTH + MARGIN_RIGHT}px) * ${(hovered + 0.5) / buckets.length})`,
            }}
          />
        )}
      </div>
    </div>
  );
}
