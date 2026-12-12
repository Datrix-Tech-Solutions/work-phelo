'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { AdvancedSection } from '@/components/molecules/hr/reports/AdvancedSection';
import { DatasetExplorer } from '@/components/molecules/hr/reports/DatasetExplorer';
import { ReportFilters } from '@/components/molecules/hr/reports/ReportFilters';
import { VisualizationPicker } from '@/components/molecules/hr/reports/VisualizationPicker';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import {
  AreaName,
  Pickable,
  addValue,
  areaLimit,
  areasFor,
  columnsOf,
  measureFor,
  nextValue,
  optionsFor,
  pickables,
  place,
  remove as removeFrom,
  rowsOf,
  scatterFieldOf,
  setAggregation,
  setRowsField,
  setValueField,
  setGranularity,
  switchVisualization,
  valueOptions,
  valuesOf,
  visualizationOf,
} from '@/lib/analytics/areas';
import {
  AGGREGATION_LABELS,
  GRANULARITY_LABELS,
  blockProblem,
  defaultGranularity,
  emptyChartBlock,
  emptyTableBlock,
} from '@/lib/hr/reportBuilder';
import {
  Aggregation,
  Granularity,
  ReportBlock,
  ReportCatalog,
  ReportPeriod,
} from '@/types/reports';

// ── The builder ────────────────────────────────────────────────────────────

interface BlockEditorProps {
  catalog: ReportCatalog;
  block: ReportBlock;
  /** The report's dates, so filters offer what is in them. */
  period: ReportPeriod;
  onChange: (block: ReportBlock) => void;
  onPeriodChange: (period: ReportPeriod) => void;
}

const AREA_TEXT: Record<AreaName, { title: string; hint: string }> = {
  fields: { title: 'Columns', hint: 'Click or drag the fields to list.' },
  rows: { title: 'Rows', hint: 'What to group by: one bar, slice or line each.' },
  columns: { title: 'Columns', hint: 'Optional. Splits each row across the top.' },
  values: { title: 'Values', hint: 'What to work out for each group.' },
  x: { title: 'X axis', hint: 'A number.' },
  y: { title: 'Y axis', hint: 'A number.' },
  label: { title: 'Label points with', hint: 'Optional. Text or a category.' },
};

const GRANULARITIES = (['day', 'month', 'quarter', 'year'] as Granularity[]).map((g) => ({
  value: g,
  label: GRANULARITY_LABELS[g],
}));

/** Sets up one analysis PivotTable style: fields go in Rows, Columns and Values. */
function AnalysisBuilder({ catalog, block, period, onChange, onPeriodChange }: BlockEditorProps) {
  const [notice, setNotice] = useState<{ area: AreaName; text: string } | null>(null);
  const dataset = catalog.datasets.find((d) => d.key === block.dataset);
  if (!dataset) return null;

  const viz = visualizationOf(block);
  const fields = pickables(dataset);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const labelOf = (key: string) => byKey.get(key)?.label ?? key;

  const field = (key: string) => byKey.get(key);
  const asOptions = (list: Pickable[]) => list.map((f) => ({ value: f.key, label: f.label }));
  const columns = block.columns ?? [];
  const rows = rowsOf(block);
  const across = columnsOf(block);
  const values = valuesOf(block);
  const isPivot = viz === 'PIVOT';
  const hasRowsArea = areasFor(viz).includes('rows');
  const valueLimit = areaLimit(block, 'values');
  const upNext = nextValue(block, fields);

  const apply = (result: ReturnType<typeof place>, area: AreaName) => {
    if (result.block) {
      setNotice(null);
      onChange(result.block);
    } else setNotice({ area, text: result.problem });
  };

  const granularity = (area: 'rows' | 'columns') => {
    const grouping = area === 'rows' ? rows : across;
    if (!grouping || byKey.get(grouping.field)?.kind !== 'date') return null;
    return (
      <SearchSelect
        label="Per"
        size="md"
        clearable={false}
        options={GRANULARITIES}
        value={grouping.granularity ?? defaultGranularity()}
        onChange={(g) => onChange(setGranularity(block, area, g as Granularity))}
      />
    );
  };

  /** One value: what to work out, and how. Always on offer, whatever has been chosen. */
  const valueRow = (index: number) => {
    const measure = values[index];
    const choices = valueOptions(block, fields, measure ? index : undefined);
    const aggregations = measure ? (byKey.get(measure.field)?.aggregations ?? []) : [];
    return (
      <div className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
        <SearchSelect
          label={index === 0 ? (valueLimit === 1 ? 'Value' : 'Values') : undefined}
          size="md"
          clearable={false}
          placeholder="Pick what to work out"
          options={asOptions(choices)}
          value={measure?.field ?? ''}
          onChange={(key) => {
            const picked = field(key);
            if (!picked) return;
            onChange(
              measure ? setValueField(block, index, picked) : addValue(block, measureFor(picked)),
            );
          }}
        />
        <SearchSelect
          size="md"
          clearable={false}
          disabled={aggregations.length < 2}
          options={aggregations.map((a) => ({ value: a, label: AGGREGATION_LABELS[a] }))}
          value={measure?.aggregation ?? ''}
          onChange={(a) => onChange(setAggregation(block, index, a as Aggregation))}
        />
        {index > 0 ? (
          <button
            type="button"
            aria-label={`Remove ${labelOf(measure?.field ?? '')}`}
            onClick={() => onChange(removeFrom(block, 'values', index))}
            className="mb-2 text-gray-500 hover:text-gray-900"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <span />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <DatasetExplorer
        catalog={catalog}
        value={block.dataset}
        onChange={(next) =>
          onChange({
            ...(viz === 'LIST'
              ? emptyTableBlock(next)
              : switchVisualization(next, emptyChartBlock(next), viz)),
            title: block.title,
          })
        }
      />
      <VisualizationPicker
        dataset={dataset}
        chartTypes={catalog.chartTypes}
        value={viz}
        onChange={(to) => {
          setNotice(null);
          onChange(switchVisualization(dataset, block, to));
        }}
      />

      <div className="flex flex-col gap-3">
        {viz === 'LIST' && (
          <>
            <MultiSelect
              label="Columns"
              size="md"
              placeholder="Pick the columns to show"
              options={asOptions(optionsFor(block, 'fields', fields))}
              value={columns}
              onChange={(next) =>
                onChange({
                  ...block,
                  columns: next,
                  sort: block.sort && next.includes(block.sort.field) ? block.sort : undefined,
                })
              }
            />
            <div className="grid grid-cols-2 gap-2">
              <SearchSelect
                label="Sort by"
                size="md"
                placeholder="No sorting"
                options={columns.map((key) => ({ value: key, label: labelOf(key) }))}
                value={block.sort?.field ?? ''}
                onChange={(f) =>
                  onChange({
                    ...block,
                    sort: f ? { field: f, direction: block.sort?.direction ?? 'asc' } : undefined,
                  })
                }
              />
              <SearchSelect
                label="Order"
                size="md"
                clearable={false}
                disabled={!block.sort}
                options={[
                  { value: 'asc', label: 'Ascending' },
                  { value: 'desc', label: 'Descending' },
                ]}
                value={block.sort?.direction ?? 'asc'}
                onChange={(direction) =>
                  block.sort &&
                  onChange({
                    ...block,
                    sort: { ...block.sort, direction: direction as 'asc' | 'desc' },
                  })
                }
              />
            </div>
          </>
        )}

        {viz === 'SCATTER' &&
          (['x', 'y', 'label'] as const).map((area) => (
            <SearchSelect
              key={area}
              label={AREA_TEXT[area].title}
              size="md"
              placeholder={AREA_TEXT[area].hint}
              clearable={area === 'label'}
              options={asOptions(optionsFor(block, area, fields)).filter(
                (o) =>
                  o.value !== scatterFieldOf(block, area === 'x' ? 'y' : 'x') || area === 'label',
              )}
              value={scatterFieldOf(block, area) ?? ''}
              onChange={(key) => {
                const picked = field(key);
                if (picked) apply(place(block, area, picked), area);
                else onChange(removeFrom(block, area));
              }}
            />
          ))}

        {(hasRowsArea || areasFor(viz).includes('values')) && (
          <div className="grid items-end gap-3 md:grid-cols-2">
            {hasRowsArea && (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <SearchSelect
                    label="Rows"
                    size="md"
                    clearable={false}
                    placeholder="Pick what to group by"
                    options={asOptions(optionsFor(block, 'rows', fields))}
                    value={rows?.field ?? ''}
                    onChange={(key) => {
                      const picked = field(key);
                      if (picked) onChange(setRowsField(block, picked, fields));
                    }}
                  />
                </div>
                {granularity('rows') && <div className="w-32">{granularity('rows')}</div>}
              </div>
            )}
            {areasFor(viz).includes('values') && valueRow(0)}
          </div>
        )}

        {isPivot && (
          <div className="grid items-end gap-3 md:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <SearchSelect
                  label="Columns (optional)"
                  size="md"
                  placeholder="Nothing across the top"
                  options={asOptions(optionsFor(block, 'columns', fields))}
                  value={across?.field ?? ''}
                  onChange={(key) => {
                    const picked = field(key);
                    if (picked) apply(place(block, 'columns', picked), 'columns');
                    else onChange(removeFrom(block, 'columns'));
                  }}
                />
              </div>
              {granularity('columns') && <div className="w-32">{granularity('columns')}</div>}
            </div>
            <p className="pb-2 text-xs text-gray-500">
              {across ? 'With columns, a summary has one value.' : ''}
            </p>
          </div>
        )}

        {areasFor(viz).includes('values') && (
          <>
            {values.slice(1).map((_, i) => (
              <div key={i + 1} className="md:w-[calc(50%-0.375rem)] md:self-end">
                {valueRow(i + 1)}
              </div>
            ))}
            {valueLimit > 1 && values.length < valueLimit && values.length > 0 && upNext && (
              <button
                type="button"
                className="self-start text-sm font-medium text-(--module-btn-bg,var(--color-brand)) hover:underline"
                onClick={() => onChange(addValue(block, upNext))}
              >
                + Add a value
              </button>
            )}
          </>
        )}
        {notice && (
          <p role="status" className="text-xs text-amber-600">
            {notice.text}
          </p>
        )}

        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-2 gap-2">
            <DatePicker
              label="From"
              value={period.from}
              maxDate={period.to}
              onChange={(from) => onPeriodChange({ ...period, from: from || undefined })}
            />
            <DatePicker
              label="To"
              value={period.to}
              minDate={period.from}
              onChange={(to) => onPeriodChange({ ...period, to: to || undefined })}
            />
          </div>
          <p className="text-xs text-gray-500">The dates apply to the whole report.</p>
        </div>
        <ReportFilters
          dataset={dataset}
          block={block}
          period={period}
          onChange={(filters) => onChange({ ...block, filters })}
        />
        <AdvancedSection>
          <Input
            label="Title (optional)"
            value={block.title ?? ''}
            maxLength={120}
            onChange={(e) => onChange({ ...block, title: e.target.value || undefined })}
          />
          {block.chartType && block.chartType !== 'SCATTER' && (
            <SearchSelect
              label="Numbers"
              size="md"
              clearable={false}
              options={[
                { value: 'full', label: 'In full (12,345)' },
                { value: 'compact', label: 'Shortened (12.3K)' },
              ]}
              value={block.display?.numberFormat ?? 'full'}
              onChange={(format) =>
                onChange({
                  ...block,
                  display: format === 'compact' ? { numberFormat: 'compact' } : undefined,
                })
              }
            />
          )}
        </AdvancedSection>
      </div>
    </div>
  );
}

// ── The panel ──────────────────────────────────────────────────────────────

interface ReportBuilderPanelProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: ReportCatalog | undefined;
  /** The report's dates, so filters offer what is in them. */
  period: ReportPeriod;
  /** The analysis being changed, or null to add a new one. */
  analysis: ReportBlock | null;
  /** The data the report is drawn from so far; a new analysis starts from the last of it. */
  startFrom?: string;
  onSave: (block: ReportBlock) => void;
  /** Whether the report has room for one more after this one is added. */
  canAddAnother?: boolean;
  onPeriodChange: (period: ReportPeriod) => void;
}

/** Sets up one analysis: what it is drawn from, how it is shown, and how it is narrowed down. */
export function ReportBuilderPanel({
  isOpen,
  onClose,
  catalog,
  period,
  analysis,
  startFrom,
  onSave,
  canAddAnother,
  onPeriodChange,
}: ReportBuilderPanelProps) {
  const [block, setBlock] = useState<ReportBlock | null>(null);
  const [added, setAdded] = useState(0);

  // Each time the panel opens it starts from the analysis being changed, or a fresh chart.
  useEffect(() => {
    if (!isOpen || !catalog) return;
    setAdded(0);
    if (analysis) {
      setBlock(structuredClone(analysis));
      return;
    }
    const first = catalog.datasets.find((d) => d.key === startFrom) ?? catalog.datasets[0];
    setBlock(first ? emptyChartBlock(first) : null);
    // Only on open: edits to the report while the panel is shut don't matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const dataset = catalog?.datasets.find((d) => d.key === block?.dataset);
  const problem = block && catalog ? blockProblem(block, dataset) : 'Nothing to add yet.';

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={onClose}
      title={analysis ? 'Edit analysis' : 'Add analysis'}
      description="Choose what to see. Everything is calculated from live data."
      width="sm:w-[960px] sm:max-w-full"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-gray-500">
            {problem ?? (added > 0 ? `${added} added to the report.` : '')}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              {added > 0 ? 'Done' : 'Cancel'}
            </Button>
            <Button
              disabled={!!problem}
              onClick={() => {
                if (!block || !catalog) return;
                onSave(block);
                // Adding keeps the form open for the next one, starting from the same data,
                // until it's closed. Editing, or a full report, closes it.
                if (analysis || !canAddAnother) return onClose();
                setAdded((n) => n + 1);
                const same = catalog.datasets.find((d) => d.key === block.dataset);
                setBlock(same ? emptyChartBlock(same) : null);
              }}
            >
              {analysis ? 'Save' : 'Add to report'}
            </Button>
          </div>
        </div>
      }
    >
      {!catalog || !block ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : catalog.datasets.length === 0 ? (
        <p className="text-sm text-gray-500">There is no data you can report on yet.</p>
      ) : (
        <div className="flex flex-col gap-5">
          <AnalysisBuilder
            catalog={catalog}
            block={block}
            period={period}
            onChange={setBlock}
            onPeriodChange={onPeriodChange}
          />
        </div>
      )}
    </SidePanel>
  );
}
