'use client';

import { SearchSelect } from '@/components/atoms/SearchSelect';
import { MeasureField } from '@/components/molecules/hr/reports/MeasureField';
import {
  GRANULARITY_LABELS,
  defaultGranularity,
  fieldsBesidePeople,
  groupableFields,
} from '@/lib/hr/reportBuilder';
import { EMPLOYEE_FILTER, Granularity, ReportCatalogDataset, ReportPivot } from '@/types/reports';

type Grouping = ReportPivot['rows'];

interface GroupingFieldProps {
  label: string;
  fields: { key: string; label: string; kind: string }[];
  value: Grouping | undefined;
  /** Lets the field be left empty. */
  optional?: boolean;
  onChange: (value: Grouping | undefined) => void;
}

function GroupingField({ label, fields, value, optional, onChange }: GroupingFieldProps) {
  const isDate = fields.find((f) => f.key === value?.field)?.kind === 'date';
  return (
    <div className="grid grid-cols-2 gap-2">
      <SearchSelect
        label={label}
        size="md"
        clearable={optional}
        placeholder="None"
        options={fields.map((f) => ({ value: f.key, label: f.label }))}
        value={value?.field ?? ''}
        onChange={(field) => {
          const picked = fields.find((f) => f.key === field);
          onChange(
            picked
              ? {
                  field,
                  granularity:
                    picked.kind === 'date'
                      ? (value?.granularity ?? defaultGranularity())
                      : undefined,
                }
              : undefined,
          );
        }}
      />
      {value && isDate && (
        <SearchSelect
          label="Per"
          size="md"
          clearable={false}
          options={(['day', 'month', 'quarter', 'year'] as Granularity[]).map((g) => ({
            value: g,
            label: GRANULARITY_LABELS[g],
          }))}
          value={value.granularity ?? defaultGranularity()}
          onChange={(granularity) =>
            onChange({ ...value, granularity: granularity as Granularity })
          }
        />
      )}
    </div>
  );
}

interface PivotFieldsProps {
  dataset: ReportCatalogDataset;
  pivot: ReportPivot;
  onChange: (pivot: ReportPivot) => void;
}

/** What a summary table has down its side, across its top and in its cells. */
export function PivotFields({ dataset, pivot, onChange }: PivotFieldsProps) {
  const groups = groupableFields(dataset);
  const down = [
    ...fieldsBesidePeople(dataset, groups),
    ...(dataset.byEmployee
      ? [{ key: EMPLOYEE_FILTER, label: dataset.personLabel ?? 'Employee', kind: 'category' }]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <GroupingField
        label="Rows"
        fields={down.filter((f) => f.key !== pivot.columns?.field)}
        value={pivot.rows}
        onChange={(rows) => rows && onChange({ ...pivot, rows })}
      />
      <GroupingField
        label="Columns (optional)"
        optional
        fields={groups.filter((f) => f.key !== pivot.rows.field)}
        value={pivot.columns}
        onChange={(columns) => onChange({ ...pivot, columns })}
      />
      <MeasureField
        label="Value"
        dataset={dataset}
        value={pivot.value}
        onChange={(value) => onChange({ ...pivot, value })}
      />
    </div>
  );
}
