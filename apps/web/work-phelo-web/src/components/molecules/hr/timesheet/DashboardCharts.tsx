'use client';

import { useState } from 'react';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { PieBreakdown, PieSlice } from '@/components/molecules/hr/projects/PieBreakdown';
import { PeriodBarChart } from '@/components/molecules/shared/PeriodBarChart';
import { periodBuckets, projectShares } from '@/lib/timesheetDashboard';
import { formatMoney, formatWorked } from '@/lib/timesheetTime';

// Checked for both themes and ordered so neighbours stay apart for colour-blind readers; the last is
// the neutral for "Other".
const COLORS = ['#2a78d6', '#1baf7a', '#c98500', '#008300', '#7b61d9', '#9ca3af'];

const hoursText = (hours: number | null) => formatWorked(Math.round((hours ?? 0) * 60));
type Buckets = ReturnType<typeof periodBuckets>;

const TOOLTIP_ROWS = 6;

/** A bar's time on each project, with the total when there is more than one. */
function projectRows({ projects, minutes }: Buckets[number]) {
  if (projects.length === 0) return [{ label: 'Hours', value: '0h' }];
  const rows = projects.slice(0, TOOLTIP_ROWS).map((p) => ({
    label: p.name,
    value: formatWorked(p.minutes),
  }));
  const rest = projects.slice(TOOLTIP_ROWS);
  if (rest.length > 0) {
    rows.push({
      label: `${rest.length} more`,
      value: formatWorked(rest.reduce((sum, p) => sum + p.minutes, 0)),
    });
  }
  return projects.length > 1 ? [...rows, { label: 'Total', value: formatWorked(minutes) }] : rows;
}

export function HoursChart({ buckets, period }: { buckets: Buckets; period: string }) {
  return (
    <PeriodBarChart
      className="h-80"
      title="Hours Logged"
      subtitle={period}
      buckets={buckets}
      series={[
        {
          label: 'Hours',
          color: COLORS[0],
          data: buckets.map((b) => b.minutes / 60),
          valueFormatter: hoursText,
        },
      ]}
      axisFormatter={(hours) => `${hours}h`}
      tooltipRows={(index) => projectRows(buckets[index])}
      emptyText="No time logged in this period."
    />
  );
}

function PieCard({
  title,
  subtitle,
  action,
  slices,
  valueLabel,
  formatValue,
  emptyText,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
  slices: PieSlice[];
  valueLabel: string;
  formatValue: (value: number) => string;
  emptyText: string;
}) {
  return (
    <DashboardCard
      title={title}
      subtitle={subtitle}
      action={action}
      isEmpty={slices.every((s) => s.value === 0)}
      emptyText={emptyText}
      allowOverflow
    >
      <PieBreakdown
        className="h-full"
        slices={slices}
        valueLabel={valueLabel}
        formatValue={formatValue}
      />
    </DashboardCard>
  );
}

const MEASURES = [
  { value: 'time', label: 'Time' },
  { value: 'cost', label: 'Cost' },
] as const;

type Measure = (typeof MEASURES)[number]['value'];

export function ProjectPieChart({
  shares,
  period,
  timeOnly = false,
}: {
  shares: ReturnType<typeof projectShares>;
  period: string;
  /** Leaves costs out, e.g. on your own dashboard. */
  timeOnly?: boolean;
}) {
  const [measure, setMeasure] = useState<Measure>('time');
  const isTime = measure === 'time';
  const format = isTime ? formatWorked : formatMoney;

  /** A project's activities by the measure shown, largest first. */
  const activityRows = (activities: ReturnType<typeof projectShares>[number]['activities']) => {
    const sorted = activities
      .map((a) => ({ label: a.name, amount: isTime ? a.minutes : a.cost }))
      .filter((a) => a.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    const rows = sorted.slice(0, TOOLTIP_ROWS).map((a) => ({
      label: a.label,
      value: format(a.amount),
    }));
    const rest = sorted.slice(TOOLTIP_ROWS);
    if (rest.length === 0) return rows;
    const total = rest.reduce((sum, a) => sum + a.amount, 0);
    return [...rows, { label: `${rest.length} more`, value: format(total) }];
  };

  const slices = shares
    .map((s) => ({
      label: s.name,
      value: isTime ? s.minutes : s.cost,
      color: COLORS[s.slot],
      details: activityRows(s.activities),
    }))
    .filter((s) => s.value > 0);

  return (
    <PieCard
      title={timeOnly ? 'My Time per Project' : 'Time and Labour Cost per Project'}
      subtitle={period}
      action={
        timeOnly ? undefined : (
          <SegmentedToggle value={measure} onChange={setMeasure} options={[...MEASURES]} />
        )
      }
      slices={slices}
      valueLabel={isTime ? 'Total time' : 'Total labour cost'}
      formatValue={format}
      emptyText={isTime ? 'No time logged in this period.' : 'No labour cost in this period.'}
    />
  );
}
