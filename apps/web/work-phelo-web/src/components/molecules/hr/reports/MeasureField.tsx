'use client';

import { SearchSelect } from '@/components/atoms/SearchSelect';
import { AGGREGATION_LABELS, numberFields } from '@/lib/hr/reportBuilder';
import { Aggregation, COUNT_FIELD, ReportCatalogDataset, ReportMeasure } from '@/types/reports';

const VALUE_AGGREGATIONS: Aggregation[] = ['sum', 'avg', 'min', 'max'];

interface MeasureFieldProps {
  label: string;
  dataset: ReportCatalogDataset;
  value: ReportMeasure;
  onChange: (value: ReportMeasure) => void;
  onRemove?: () => void;
}

/** One measure: a field and how to total it. */
export function MeasureField({ label, dataset, value, onChange, onRemove }: MeasureFieldProps) {
  const isCount = value.field === COUNT_FIELD;
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-2 gap-2">
        <SearchSelect
          label={label}
          size="md"
          clearable={false}
          options={[
            { value: COUNT_FIELD, label: 'Number of records' },
            ...numberFields(dataset).map((f) => ({ value: f.key, label: f.label })),
          ]}
          value={value.field}
          onChange={(field) =>
            onChange({
              field,
              aggregation: field === COUNT_FIELD ? 'count' : 'sum',
            })
          }
        />
        {isCount ? (
          <div className="self-end pb-3 text-sm text-gray-500">Counted as is</div>
        ) : (
          <SearchSelect
            label="Calculated as"
            size="md"
            clearable={false}
            options={VALUE_AGGREGATIONS.map((a) => ({ value: a, label: AGGREGATION_LABELS[a] }))}
            value={value.aggregation}
            onChange={(aggregation) =>
              onChange({ ...value, aggregation: aggregation as Aggregation })
            }
          />
        )}
      </div>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="self-start text-xs text-gray-500 hover:text-red-600"
        >
          Remove this comparison
        </button>
      )}
    </div>
  );
}
