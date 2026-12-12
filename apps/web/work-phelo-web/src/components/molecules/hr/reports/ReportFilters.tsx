'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { reportEmployeesQuery, runReportBlockQuery } from '@/hooks/hr/useReports';
import { apiErrorMessage } from '@/lib/apiError';
import {
  MAX_FILTER_VALUES,
  fieldsBesidePeople,
  filterableFields,
  opLabel,
  opsFor,
} from '@/lib/hr/reportBuilder';
import {
  COUNT_FIELD,
  EMPLOYEE_FILTER,
  ReportBlock,
  ReportCatalogDataset,
  ReportFilter,
  ReportFilterOp,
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
      label="Values"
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
      label="Values"
      size="md"
      placeholder={isLoading ? 'Loading…' : anyLabel}
      options={options}
      value={filter.values}
      error={isError ? apiErrorMessage(error, 'The names could not be loaded.') : undefined}
      onChange={(values) => onChange(values.slice(0, MAX_FILTER_VALUES))}
    />
  );
}

const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * Typed numbers. What is typed is kept here, so half a number ("-", "2.") can be on screen
 * without the filter asking the server anything; the filter only holds whole numbers.
 */
function NumberValues({
  count,
  values,
  onChange,
}: {
  count: 1 | 2;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState(() =>
    Array.from({ length: count }, (_, i) => values[i] ?? ''),
  );
  const change = (index: number, text: string) => {
    if (!/^-?\d*\.?\d*$/.test(text)) return;
    const next = draft.map((d, i) => (i === index ? text : d));
    setDraft(next);
    onChange(next.every((d) => NUMERIC.test(d)) ? next : []);
  };

  return (
    <div className="grid grid-cols-2 gap-2">
      <Input
        label={count === 2 ? 'From' : 'Number'}
        inputMode="decimal"
        value={draft[0]}
        onChange={(e) => change(0, e.target.value)}
        className={count === 1 ? 'col-span-2' : undefined}
      />
      {count === 2 && (
        <Input
          label="To"
          inputMode="decimal"
          value={draft[1]}
          onChange={(e) => change(1, e.target.value)}
        />
      )}
    </div>
  );
}

/** The values a filter compares with, in the form its field and operator call for. */
function ComparisonValues({
  field,
  op,
  filter,
  onChange,
}: {
  field: { kind: string; label: string } | undefined;
  op: ReportFilterOp;
  filter: ReportFilter;
  onChange: (values: string[]) => void;
}) {
  const count = op === 'between' ? 2 : 1;

  if (field?.kind === 'date') {
    const [from = '', to = ''] = filter.values;
    return (
      <div className="grid grid-cols-2 gap-2">
        <div className={count === 1 ? 'col-span-2' : undefined}>
          <DatePicker
            label={count === 2 ? 'From' : 'Date'}
            value={from || undefined}
            maxDate={count === 2 ? to || undefined : undefined}
            onChange={(value) => {
              if (count === 1) onChange(value ? [value] : []);
              else onChange(value && to ? [value, to] : value ? [value, ''] : []);
            }}
          />
        </div>
        {count === 2 && (
          <DatePicker
            label="To"
            value={to || undefined}
            minDate={from || undefined}
            onChange={(value) => onChange(from && value ? [from, value] : value ? ['', value] : [])}
          />
        )}
      </div>
    );
  }

  if (field?.kind === 'number') {
    return <NumberValues count={count} values={filter.values} onChange={onChange} />;
  }

  return (
    <Input
      label="Text"
      value={filter.values[0] ?? ''}
      onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}
    />
  );
}

/** Whether changing the operator keeps the values: a list stays a list, one value stays one. */
const valueShape = (op: ReportFilterOp) =>
  op === 'in' || op === 'notIn' ? 'list' : op === 'between' ? 'range' : 'one';

interface ReportFiltersProps {
  dataset: ReportCatalogDataset;
  block: ReportBlock;
  period: ReportPeriod;
  onChange: (filters: ReportFilter[] | undefined) => void;
}

/** Narrows a table or chart: to some departments, to days over a number, to a span of dates. */
export function ReportFilters({ dataset, block, period, onChange }: ReportFiltersProps) {
  const fields = [
    ...fieldsBesidePeople(dataset, filterableFields(dataset)),
    ...(dataset.byEmployee
      ? [
          {
            key: EMPLOYEE_FILTER,
            label: dataset.personLabel ?? 'Employees',
            kind: 'category' as const,
            operators: ['in', 'notIn'] as ReportFilterOp[],
          },
        ]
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
        const field = fields.find((f) => f.key === filter.field);
        const label = field?.label ?? filter.field;
        const op = filter.op ?? 'in';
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
                onChange={(key) => {
                  const next = fields.find((f) => f.key === key);
                  set(index, { field: key, op: opsFor(next)[0], values: [] });
                }}
              />
            </div>
            <div className="min-w-0 flex-2">
              <SearchSelect
                label="Condition"
                size="md"
                clearable={false}
                options={opsFor(field).map((value) => ({
                  value,
                  label: opLabel(value, field?.kind),
                }))}
                value={op}
                onChange={(value) => {
                  const next = value as ReportFilterOp;
                  set(index, {
                    ...filter,
                    op: next,
                    values: valueShape(next) === valueShape(op) ? filter.values : [],
                  });
                }}
              />
            </div>
            <div key={`${filter.field}:${valueShape(op)}`} className="min-w-0 flex-3">
              {filter.field === EMPLOYEE_FILTER ? (
                <EmployeeValues
                  anyLabel={dataset.personLabel ? 'Anyone' : 'Any employee'}
                  dataset={dataset.key}
                  filter={filter}
                  period={period}
                  onChange={(values) => set(index, { ...filter, values })}
                />
              ) : field?.kind === 'category' || !field ? (
                <FilterValues
                  dataset={dataset.key}
                  filter={filter}
                  label={label}
                  period={period}
                  onChange={(values) => set(index, { ...filter, values })}
                />
              ) : (
                <ComparisonValues
                  field={field}
                  op={op}
                  filter={filter}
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
            onChange([...filters, { field: next.key, op: opsFor(next)[0], values: [] }]);
          }}
        >
          + Add a filter
        </button>
      )}
    </div>
  );
}
