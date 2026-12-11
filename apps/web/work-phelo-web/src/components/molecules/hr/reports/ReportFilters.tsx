'use client';

import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { reportEmployeesQuery, runReportBlockQuery } from '@/hooks/hr/useReports';
import { apiErrorMessage } from '@/lib/apiError';
import { MAX_FILTER_VALUES, fieldsBesidePeople, filterableFields } from '@/lib/hr/reportBuilder';
import {
  COUNT_FIELD,
  EMPLOYEE_FILTER,
  ReportBlock,
  ReportCatalogDataset,
  ReportFilter,
  ReportPeriod,
} from '@/types/reports';

interface FilterValuesProps {
  dataset: string;
  filter: ReportFilter;
  label: string;
  period: ReportPeriod;
  onChange: (values: string[]) => void;
}

/** The values one filter keeps. The choices are the groups found by counting records by it. */
function FilterValues({ dataset, filter, label, period, onChange }: FilterValuesProps) {
  const { data, isLoading, isError, error } = useQuery(
    runReportBlockQuery(
      'CHART',
      {
        dataset,
        chartType: 'BAR',
        groupBy: { field: filter.field },
        measures: [{ field: COUNT_FIELD, aggregation: 'count' }],
      },
      period,
    ),
  );
  const found = data?.type === 'CHART' ? data.rows.map((row) => row.group) : [];
  // A picked value with no records in these dates is still listed, so it can be unpicked.
  const options = [...new Set([...found, ...filter.values])]
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ value, label: value }));

  return (
    <MultiSelect
      label="Is any of"
      size="md"
      placeholder={isLoading ? 'Loading…' : `Any ${label.toLowerCase()}`}
      options={options}
      value={filter.values}
      error={isError ? apiErrorMessage(error, 'The choices could not be loaded.') : undefined}
      onChange={(values) => onChange(values.slice(0, MAX_FILTER_VALUES))}
    />
  );
}

/** Picks particular people, from those with records in the report's dates. */
function EmployeeValues({
  dataset,
  filter,
  period,
  anyLabel,
  onChange,
}: Omit<FilterValuesProps, 'label'> & { anyLabel: string }) {
  const { data = [], isLoading, isError, error } = useQuery(reportEmployeesQuery(dataset, period));
  const options = data.map((e) => ({
    value: e.id,
    label: e.name,
    sublabel: e.detail ?? undefined,
  }));
  // Someone picked who has no records in these dates is still listed, so they can be unpicked.
  for (const id of filter.values) {
    if (!isLoading && !data.some((e) => e.id === id)) {
      options.push({ value: id, label: 'Not in these dates', sublabel: undefined });
    }
  }

  return (
    <MultiSelect
      label="Is any of"
      size="md"
      placeholder={isLoading ? 'Loading…' : anyLabel}
      options={options}
      value={filter.values}
      error={isError ? apiErrorMessage(error, 'The names could not be loaded.') : undefined}
      onChange={(values) => onChange(values.slice(0, MAX_FILTER_VALUES))}
    />
  );
}

interface ReportFiltersProps {
  dataset: ReportCatalogDataset;
  block: ReportBlock;
  period: ReportPeriod;
  onChange: (filters: ReportFilter[] | undefined) => void;
}

/** Narrows a table or chart to some departments, leave types and the like. */
export function ReportFilters({ dataset, block, period, onChange }: ReportFiltersProps) {
  const fields: { key: string; label: string }[] = [
    ...fieldsBesidePeople(dataset, filterableFields(dataset)),
    ...(dataset.byEmployee
      ? [{ key: EMPLOYEE_FILTER, label: dataset.personLabel ?? 'Employees' }]
      : []),
  ];
  const filters = block.filters ?? [];
  const unused = fields.filter((field) => !filters.some((f) => f.field === field.key));
  if (fields.length === 0) return null;

  const set = (index: number, filter: ReportFilter) =>
    onChange(filters.map((f, i) => (i === index ? filter : f)));

  return (
    <div className="flex flex-col items-start gap-2">
      {filters.map((filter, index) => {
        const label = fields.find((f) => f.key === filter.field)?.label ?? filter.field;
        return (
          <div key={filter.field} className="flex w-full items-end gap-2">
            <div className="min-w-0 flex-2">
              <SearchSelect
                label="Only include"
                size="md"
                clearable={false}
                options={fields
                  .filter((f) => f.key === filter.field || unused.includes(f))
                  .map((f) => ({ value: f.key, label: f.label }))}
                value={filter.field}
                onChange={(field) => set(index, { field, values: [] })}
              />
            </div>
            <div className="min-w-0 flex-3">
              {filter.field === EMPLOYEE_FILTER ? (
                <EmployeeValues
                  anyLabel={dataset.personLabel ? 'Anyone' : 'Any employee'}
                  dataset={dataset.key}
                  filter={filter}
                  period={period}
                  onChange={(values) => set(index, { ...filter, values })}
                />
              ) : (
                <FilterValues
                  dataset={dataset.key}
                  filter={filter}
                  label={label}
                  period={period}
                  onChange={(values) => set(index, { ...filter, values })}
                />
              )}
            </div>
            <button
              type="button"
              aria-label={`Remove the ${label.toLowerCase()} filter`}
              onClick={() => {
                const rest = filters.filter((_, i) => i !== index);
                onChange(rest.length ? rest : undefined);
              }}
              className="mb-3 shrink-0 text-gray-400 hover:text-red-600"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        );
      })}
      {unused.length > 0 && (
        <button
          type="button"
          className="text-sm font-medium text-(--module-btn-bg,var(--color-brand)) hover:underline"
          onClick={() => {
            // Department is what people narrow by most, so it's offered first.
            const next = unused.find((f) => f.key === 'department') ?? unused[0];
            onChange([...filters, { field: next.key, values: [] }]);
          }}
        >
          + Add a filter
        </button>
      )}
    </div>
  );
}
