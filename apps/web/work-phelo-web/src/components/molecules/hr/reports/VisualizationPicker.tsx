'use client';

import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { ChartTypePicker } from '@/components/molecules/hr/reports/ChartTypePicker';
import { Visualization, visualizationProblem } from '@/lib/analytics/areas';
import { ChartType, ReportCatalogDataset } from '@/types/reports';

interface VisualizationPickerProps {
  dataset: ReportCatalogDataset;
  chartTypes: ChartType[];
  value: Visualization;
  onChange: (value: Visualization) => void;
}

type Mode = 'TABLE' | 'CHART';

const isTable = (value: Visualization) => value === 'LIST' || value === 'PIVOT';

/**
 * Two kinds of thing to make: a table (a summary or a list) or a chart. A table says which of the
 * two; a chart says which type. Switching kind picks the usual starting point of the other.
 */
export function VisualizationPicker({
  dataset,
  chartTypes,
  value,
  onChange,
}: VisualizationPickerProps) {
  const mode: Mode = isTable(value) ? 'TABLE' : 'CHART';
  const summaryProblem = visualizationProblem(dataset, 'PIVOT');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-bold text-gray-900">Show me</span>
        <SegmentedToggle
          value={mode}
          onChange={(next) => {
            if (next === mode) return;
            onChange(next === 'TABLE' ? (summaryProblem ? 'LIST' : 'PIVOT') : 'BAR');
          }}
          options={[
            { label: 'Table', value: 'TABLE' },
            { label: 'Chart', value: 'CHART' },
          ]}
        />
      </div>

      {mode === 'TABLE' ? (
        <SegmentedToggle
          value={value as 'LIST' | 'PIVOT'}
          onChange={onChange}
          options={[
            { label: 'Summary', value: 'PIVOT' },
            { label: 'List', value: 'LIST' },
          ]}
        />
      ) : (
        <ChartTypePicker
          dataset={dataset}
          types={chartTypes}
          value={value as ChartType}
          onChange={onChange}
        />
      )}
      {mode === 'TABLE' && summaryProblem && value === 'LIST' && (
        <p className="text-xs text-gray-500">There is nothing here to summarise by.</p>
      )}
    </div>
  );
}
