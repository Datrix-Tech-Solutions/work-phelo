'use client';

import { useQueries } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { runReportBlockQuery } from '@/hooks/hr/useReports';
import {
  MAX_FILTER_VALUES,
  analysisName,
  dimensionLabels,
  filterReach,
} from '@/lib/hr/reportBuilder';
import {
  COUNT_FIELD,
  ReportBlock,
  ReportCatalogDataset,
  ReportLevelFilter,
  ReportPeriod,
} from '@/types/reports';

/** The most filters a whole report holds. */
const MAX_REPORT_FILTERS = 10;

const CONDITIONS = [
  { value: 'in', label: 'Is any of' },
  { value: 'notIn', label: 'Is none of' },
];

interface RowProps {
  filter: ReportLevelFilter;
  label: string;
  /** The data this filter reaches, so the choices are what that data holds. */
  reached: ReportCatalogDataset[];
  blocks: ReportBlock[];
  datasets: ReportCatalogDataset[];
  period: ReportPeriod;
  /** Dimensions still free to switch to. */
  free: { value: string; label: string }[];
  onChange: (filter: ReportLevelFilter) => void;
  onRemove: () => void;
}

function ReportLevelFilterRow({
  filter,
  label,
  reached,
  blocks,
  datasets,
  period,
  free,
  onChange,
  onRemove,
}: RowProps) {
  const reach = filterReach(filter.dimension, blocks, datasets);

  // One count per dataset it reaches, to learn the values there are. Their own caches are shared
  // with the analysis-level filters, so a value list is fetched once.
  const lists = useQueries({
    queries: reached.flatMap((dataset) => {
      const field = dataset.shared?.find((s) => s.dimension === filter.dimension)?.field;
      return field
        ? [
            runReportBlockQuery(
              'CHART',
              {
                dataset: dataset.key,
                chartType: 'BAR',
                groupBy: { field },
                measures: [{ field: COUNT_FIELD, aggregation: 'count' }],
              },
              period,
            ),
          ]
        : [];
    }),
  });
  const loading = lists.some((q) => q.isLoading);
  const found = lists.flatMap((q) =>
    q.data?.type === 'CHART' ? q.data.rows.map((r) => r.group) : [],
  );
  // A picked value with no records in these dates is still listed, so it can be unpicked.
  const options = [...new Set([...found, ...filter.values])]
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ value, label: value }));

  const names = (list: ReportBlock[]) =>
    list
      .map((block) =>
        analysisName(
          block,
          datasets.find((d) => d.key === block.dataset),
          blocks.indexOf(block) + 1,
        ),
      )
      .join(', ');

  return (
    <div className="flex flex-col gap-1">
      <div className="flex w-full items-end gap-2">
        <div className="min-w-0 flex-2">
          <SearchSelect
            label="Filter the whole report by"
            size="md"
            clearable={false}
            options={[{ value: filter.dimension, label }, ...free]}
            value={filter.dimension}
            onChange={(dimension) => onChange({ dimension, op: filter.op, values: [] })}
          />
        </div>
        <div className="min-w-0 flex-2">
          <SearchSelect
            label="Condition"
            size="md"
            clearable={false}
            options={CONDITIONS}
            value={filter.op ?? 'in'}
            onChange={(op) => onChange({ ...filter, op: op as 'in' | 'notIn' })}
          />
        </div>
        <div className="min-w-0 flex-3">
          <MultiSelect
            label="Values"
            size="md"
            placeholder={loading ? 'Loading…' : `Any ${label.toLowerCase()}`}
            options={options}
            value={filter.values}
            onChange={(values) =>
              onChange({ ...filter, values: values.slice(0, MAX_FILTER_VALUES) })
            }
          />
        </div>
        <button
          type="button"
          aria-label={`Remove the ${label.toLowerCase()} filter for the whole report`}
          onClick={onRemove}
          className="mb-3 shrink-0 text-gray-400 hover:text-red-600"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="text-xs text-gray-500">
        <span title={names(reach.reached)}>
          Applies to {reach.reached.length} of {blocks.length} analyses
        </span>
        {reach.missed.length > 0 && (
          <span title={names(reach.missed)}>
            {' '}
            · not applied to {names(reach.missed)} (no {label.toLowerCase()} in their data)
          </span>
        )}
      </p>
    </div>
  );
}

interface ReportLevelFiltersProps {
  filters: ReportLevelFilter[];
  blocks: ReportBlock[];
  datasets: ReportCatalogDataset[];
  period: ReportPeriod;
  onChange: (filters: ReportLevelFilter[]) => void;
}

/**
 * Filters for the whole report. Each is on a shared dimension, such as department, and reaches
 * only the analyses whose data carries it; the others are left as they are, and said so.
 */
export function ReportLevelFilters({
  filters,
  blocks,
  datasets,
  period,
  onChange,
}: ReportLevelFiltersProps) {
  // Only dimensions that some analysis in the report has are worth offering.
  const inReport = datasets.filter((d) => blocks.some((b) => b.dataset === d.key));
  const labels = dimensionLabels(inReport);
  if (labels.size === 0) return null;

  const options = [...labels].map(([value, label]) => ({ value, label }));
  const free = options.filter((o) => !filters.some((f) => f.dimension === o.value));

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {filters.map((filter, index) => (
        <ReportLevelFilterRow
          key={filter.dimension}
          filter={filter}
          label={labels.get(filter.dimension) ?? filter.dimension}
          reached={inReport.filter((d) => d.shared?.some((s) => s.dimension === filter.dimension))}
          blocks={blocks}
          datasets={datasets}
          period={period}
          free={free}
          onChange={(next) => onChange(filters.map((f, i) => (i === index ? next : f)))}
          onRemove={() => onChange(filters.filter((_, i) => i !== index))}
        />
      ))}
      {free.length > 0 && filters.length < MAX_REPORT_FILTERS && (
        <button
          type="button"
          className="self-start text-sm font-medium text-(--module-btn-bg,var(--color-brand)) hover:underline"
          onClick={() => onChange([...filters, { dimension: free[0].value, values: [] }])}
        >
          + Filter the whole report
        </button>
      )}
    </div>
  );
}
