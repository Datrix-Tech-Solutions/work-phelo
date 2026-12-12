'use client';

import { ReactNode, useState } from 'react';
import { ScatterChart } from '@mui/x-charts/ScatterChart';
import { Skeleton } from '@/components/atoms/Skeleton';
import { PieBreakdown } from '@/components/molecules/hr/projects/PieBreakdown';
import { ChartTooltip } from '@/components/molecules/shared/ChartTooltip';
import { PeriodComboChart } from '@/components/molecules/shared/PeriodComboChart';
import { PeriodBarChart } from '@/components/molecules/shared/PeriodBarChart';
import { PeriodLineChart } from '@/components/molecules/shared/PeriodLineChart';
import { useFilterCaption, useRunReportBlock } from '@/hooks/hr/useReports';
import { useElementSize } from '@/hooks/useElementSize';
import { apiErrorMessage } from '@/lib/apiError';
import { CHART_TYPE_LABELS } from '@/lib/hr/reportBuilder';
import { cardClass } from '@/lib/utils';
import { ChartResult, ChartType, NumberFormat, ReportBlock, ReportPeriod } from '@/types/reports';

const COLORS = [
  '#2a78d6',
  '#1baf7a',
  '#eb6834',
  '#a855f7',
  '#e34948',
  '#eda100',
  '#06b6d4',
  '#ec4899',
  '#14b8a6',
  '#84cc16',
];

// Heights in pixels. A horizontal bar chart gets a row per group on top of its heading and axis.
const CARD_HEIGHT = 240;
const MAX_CARD_HEIGHT = 960;
const CARD_CHROME = 90;
const GROUP_HEIGHT = 26;
const COMPARED_GROUP_HEIGHT = 36;

function chartHeight(
  chartType: ChartType | undefined,
  result: ChartResult | null,
  chosen?: number,
) {
  // A height chosen by hand always wins over the one the chart would pick.
  if (chosen) return chosen;
  if (chartType !== 'BAR_HORIZONTAL' || !result) return CARD_HEIGHT;
  const perGroup = result.measures.length > 1 ? COMPARED_GROUP_HEIGHT : GROUP_HEIGHT;
  const wanted = CARD_CHROME + result.rows.length * perGroup;
  return Math.min(MAX_CARD_HEIGHT, Math.max(CARD_HEIGHT, wanted));
}

const AXIS_TEXT = { fontSize: 11, fill: 'var(--color-gray-700)' };
const EMPTY_TEXT = 'No data for this selection.';

const formatFull = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('en-GB', { maximumFractionDigits: 2 });
const formatShort = (value: number | null) =>
  value === null
    ? '—'
    : value.toLocaleString('en-GB', { notation: 'compact', maximumFractionDigits: 1 });

/** A figure as the analysis is set to show it: in full, or shortened (12.3K). */
const figureFormatter = (format: NumberFormat | undefined) =>
  format === 'compact' ? formatShort : formatFull;
const formatNumber = formatFull;

/** Short axis ticks, so large totals fit beside the plot. */
const formatTick = (value: number) =>
  value.toLocaleString('en-GB', { notation: 'compact', maximumFractionDigits: 1 });

function Scatter({ result }: { result: ChartResult }) {
  const [plotRef, { width, height }] = useElementSize<HTMLDivElement>();
  const points = result.points ?? [];
  const [hovered, setHovered] = useState<number | null>(null);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const active = hovered !== null ? points[hovered] : undefined;

  return (
    <div
      ref={plotRef}
      className="relative flex-1 min-h-0"
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        setPointer({ x: event.clientX - box.left, y: event.clientY - box.top });
      }}
      onPointerLeave={() => setHovered(null)}
    >
      {width > 0 && height > 0 && (
        <ScatterChart
          width={width}
          height={height}
          series={[
            {
              data: points.map((p, i) => ({ x: p.x, y: p.y, id: i })),
              color: COLORS[0],
              highlightScope: { highlight: 'item' },
            },
          ]}
          onHighlightChange={(item) => setHovered(item?.dataIndex ?? null)}
          slotProps={{ tooltip: { trigger: 'none' } as never }}
          xAxis={[{ label: result.measures[0]?.label, tickLabelStyle: AXIS_TEXT }]}
          yAxis={[{ label: result.measures[1]?.label, tickLabelStyle: AXIS_TEXT }]}
          hideLegend
          grid={{ horizontal: true, vertical: true }}
          sx={{
            '& .MuiChartsGrid-line': { stroke: 'var(--color-gray-200)', strokeDasharray: '3 3' },
          }}
        />
      )}

      {active && (
        <ChartTooltip
          title={active.label ?? 'Record'}
          color={COLORS[0]}
          rows={[
            { label: result.measures[0]?.label ?? 'X', value: formatNumber(active.x) },
            { label: result.measures[1]?.label ?? 'Y', value: formatNumber(active.y) },
          ]}
          style={{ left: pointer.x, top: pointer.y - 10 }}
        />
      )}
    </div>
  );
}

interface ReportChartBlockProps {
  block: ReportBlock;
  period: ReportPeriod;
  /** Shown when the block has no title of its own. */
  fallbackTitle: string;
}

/** One chart of a report, drawn as the matching dashboard card. It sets its own height; the grid sets its width. */
export function ReportChartBlock({ block, period, fallbackTitle }: ReportChartBlockProps) {
  const { data, isLoading, isError, error } = useRunReportBlock('CHART', block, period);
  const result = data?.type === 'CHART' ? data : null;
  const chartType = result?.chartType ?? block.chartType;
  const title = block.title || fallbackTitle;
  const filtered = useFilterCaption(block, period);
  const subtitle = [
    chartType ? CHART_TYPE_LABELS[chartType] : '',
    result?.groupBy ? `by ${result.groupBy.label.toLowerCase()}` : '',
    filtered,
    result?.truncated ? 'incomplete, dataset too large' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const format = figureFormatter(block.display?.numberFormat);
  const rows = result?.rows ?? [];
  const buckets = rows.map((row) => ({ label: row.group, detail: row.group }));
  const series = (result?.measures ?? []).map((measure, i) => ({
    label: measure.label,
    color: COLORS[i % COLORS.length],
    data: rows.map((row) => row.values[i] ?? null),
    valueFormatter: format,
  }));
  const errorText = isError ? apiErrorMessage(error, 'This chart could not be loaded.') : undefined;

  // A share of the total only means something for values that add up.
  const showShare = (block.measures ?? []).every(
    (measure) => measure.aggregation === 'count' || measure.aggregation === 'sum',
  );

  const shared = {
    showShare,
    title,
    subtitle,
    buckets,
    series,
    isLoading,
    isError,
    errorText,
    emptyText: EMPTY_TEXT,
    axisFormatter: formatTick,
    className: 'h-full',
  };

  const frame = (chart: ReactNode) => (
    <div style={{ height: chartHeight(chartType, result, block.layout?.height) }}>{chart}</div>
  );

  if (chartType === 'KPI') {
    const value = result?.rows[0]?.values[0] ?? null;
    return frame(
      <div className={cardClass('relative flex h-full flex-col justify-between p-4', 'glass')}>
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <span className="text-xs text-gray-400">{subtitle}</span>
        </div>
        {isLoading ? (
          <Skeleton className="h-12 w-40" />
        ) : errorText ? (
          <p className="text-sm text-gray-400">{errorText}</p>
        ) : (
          <p className="text-4xl font-bold tabular-nums text-gray-900">
            {format(value)}
            <span className="ml-2 text-sm font-normal text-gray-500">
              {result?.measures[0]?.label}
            </span>
          </p>
        )}
      </div>,
    );
  }

  if (chartType === 'COMBO') {
    return frame(<PeriodComboChart {...shared} className="h-full" />);
  }

  if (chartType === 'LINE' || chartType === 'AREA') {
    return frame(<PeriodLineChart {...shared} area={chartType === 'AREA'} />);
  }

  if (chartType === 'BAR' || chartType === 'BAR_STACKED' || chartType === 'BAR_HORIZONTAL') {
    return frame(
      <PeriodBarChart
        {...shared}
        stacked={chartType === 'BAR_STACKED'}
        horizontal={chartType === 'BAR_HORIZONTAL'}
        wholeNumbers={series.every((s) =>
          s.data.every((value) => value === null || Number.isInteger(value)),
        )}
      />,
    );
  }

  // Pies colour by group and only show the groups that have something to slice.
  const slices = rows
    .filter((row) => (row.values[0] ?? 0) > 0)
    .map((row, i) => ({
      label: row.group,
      value: row.values[0] as number,
      color: COLORS[i % COLORS.length],
    }));
  const isEmpty = chartType === 'SCATTER' ? !result?.points?.length : slices.length === 0;

  return frame(
    <div className={cardClass('relative hover:z-20 flex h-full flex-col gap-2 p-3', 'glass')}>
      <div className="flex flex-col">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <span className="text-xs text-gray-400">{subtitle}</span>
      </div>

      {isLoading ? (
        <Skeleton className="flex-1 min-h-0 w-full" />
      ) : isError || isEmpty || !result ? (
        <div className="flex flex-1 min-h-0 items-center justify-center text-center text-sm text-gray-400">
          {errorText ?? EMPTY_TEXT}
        </div>
      ) : chartType === 'SCATTER' ? (
        <Scatter result={result} />
      ) : (
        <PieBreakdown
          className="flex-1"
          slices={slices}
          valueLabel={result.measures[0]?.label}
          formatValue={(value) => format(value)}
        />
      )}
    </div>,
  );
}
