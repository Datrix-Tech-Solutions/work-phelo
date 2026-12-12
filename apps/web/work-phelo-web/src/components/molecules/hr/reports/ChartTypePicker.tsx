import {
  ChartArea,
  ChartBar,
  ChartColumn,
  ChartColumnStacked,
  ChartLine,
  ChartPie,
  ChartScatter,
  ChartNoAxesCombined,
  Hash,
  Circle,
  LucideIcon,
} from 'lucide-react';
import { CHART_TYPE_LABELS, chartTypeProblem } from '@/lib/hr/reportBuilder';
import { cn } from '@/lib/utils';
import { ChartType, ReportCatalogDataset } from '@/types/reports';

const CHART_ICONS: Record<ChartType, LucideIcon> = {
  BAR: ChartColumn,
  BAR_HORIZONTAL: ChartBar,
  BAR_STACKED: ChartColumnStacked,
  LINE: ChartLine,
  AREA: ChartArea,
  PIE: ChartPie,
  DONUT: Circle,
  SCATTER: ChartScatter,
  KPI: Hash,
  COMBO: ChartNoAxesCombined,
};

interface ChartTypePickerProps {
  dataset: ReportCatalogDataset;
  /** The chart types the API offers. */
  types: ChartType[];
  value: ChartType;
  onChange: (value: ChartType) => void;
}

/** Every chart type side by side. Ones the data can't fill are greyed out and say why. */
export function ChartTypePicker({ dataset, types, value, onChange }: ChartTypePickerProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-bold text-gray-900">Chart type</span>
      <div role="radiogroup" aria-label="Chart type" className="grid grid-cols-4 gap-2">
        {(Object.keys(CHART_ICONS) as ChartType[])
          .filter((type) => types.includes(type))
          .map((type) => {
            const Icon = CHART_ICONS[type];
            const problem = chartTypeProblem(dataset, type);
            const selected = type === value;
            return (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={problem !== null}
                title={problem ?? undefined}
                onClick={() => onChange(type)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center text-xs',
                  selected
                    ? 'border-(--module-btn-bg,var(--color-brand)) text-(--module-btn-bg,var(--color-brand)) font-semibold'
                    : 'border-gray-200 text-gray-600 hover:border-gray-400',
                  'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-gray-200',
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {CHART_TYPE_LABELS[type]}
              </button>
            );
          })}
      </div>
    </div>
  );
}
