'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { ChartTypePicker } from '@/components/molecules/hr/reports/ChartTypePicker';
import { MeasureField } from '@/components/molecules/hr/reports/MeasureField';
import { PivotFields } from '@/components/molecules/hr/reports/PivotFields';
import { ReportFilters } from '@/components/molecules/hr/reports/ReportFilters';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { MODULE_LABELS } from '@/lib/analytics/modules';
import {
  CHART_TYPE_LABELS,
  GRANULARITY_LABELS,
  blockProblem,
  chartSummary,
  comparisonMeasure,
  defaultGranularity,
  emptyChartBlock,
  emptyPivotBlock,
  emptyTableBlock,
  groupableFields,
  isOnePointChart,
  numberFields,
  specProblem,
  withChartType,
} from '@/lib/hr/reportBuilder';
import { cardClass } from '@/lib/utils';
import {
  Granularity,
  ReportBlock,
  ReportCatalog,
  ReportCatalogDataset,
  ReportMeasure,
  ReportPeriod,
  ReportSpec,
  ReportType,
} from '@/types/reports';

const TYPE_OPTIONS: { label: string; value: ReportType }[] = [
  { label: 'Table', value: 'TABLE' },
  { label: 'Charts', value: 'CHART' },
];

const newBlock = (type: ReportType, dataset: ReportCatalogDataset): ReportBlock =>
  type === 'TABLE' ? emptyTableBlock(dataset) : emptyChartBlock(dataset);

// ── Dataset picker shared by both block kinds ──────────────────────────────

interface DatasetFieldProps {
  catalog: ReportCatalog;
  value: string;
  onChange: (dataset: ReportCatalogDataset) => void;
}

function DatasetField({ catalog, value, onChange }: DatasetFieldProps) {
  return (
    <SearchSelect
      label="Data"
      size="md"
      clearable={false}
      options={catalog.datasets.map((d) => ({
        value: d.key,
        label: d.label,
        // Which module it's from only needs saying when there is more than one.
        sublabel:
          d.module && catalog.datasets.some((other) => other.module !== d.module)
            ? `${MODULE_LABELS[d.module]} · ${d.description}`
            : d.description,
      }))}
      value={value}
      onChange={(key) => {
        const dataset = catalog.datasets.find((d) => d.key === key);
        if (dataset) onChange(dataset);
      }}
    />
  );
}

// ── Table block ────────────────────────────────────────────────────────────

interface BlockEditorProps {
  catalog: ReportCatalog;
  block: ReportBlock;
  /** The report's dates, so filters offer what is in them. */
  period: ReportPeriod;
  onChange: (block: ReportBlock) => void;
}

function TableBlockEditor({ catalog, block, period, onChange }: BlockEditorProps) {
  const dataset = catalog.datasets.find((d) => d.key === block.dataset);
  if (!dataset) return null;
  const columns = block.columns ?? [];

  return (
    <div className="flex flex-col gap-4">
      <DatasetField
        catalog={catalog}
        value={block.dataset}
        onChange={(next) => onChange(block.pivot ? emptyPivotBlock(next) : emptyTableBlock(next))}
      />
      {dataset.pivot && (
        <SegmentedToggle
          value={block.pivot ? 'SUMMARY' : 'LIST'}
          onChange={(mode) => {
            if ((mode === 'SUMMARY') === !!block.pivot) return;
            const next = mode === 'SUMMARY' ? emptyPivotBlock(dataset) : emptyTableBlock(dataset);
            onChange({ ...next, filters: block.filters });
          }}
          options={[
            { label: 'List', value: 'LIST' },
            { label: 'Summary', value: 'SUMMARY' },
          ]}
        />
      )}
      {block.pivot ? (
        <PivotFields
          dataset={dataset}
          pivot={block.pivot}
          onChange={(pivot) => onChange({ ...block, pivot })}
        />
      ) : (
        <>
          <MultiSelect
            label="Columns"
            size="md"
            placeholder="Pick the columns to show"
            options={dataset.fields.map((f) => ({ value: f.key, label: f.label }))}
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
              options={columns.map((key) => ({
                value: key,
                label: dataset.fields.find((f) => f.key === key)?.label ?? key,
              }))}
              value={block.sort?.field ?? ''}
              onChange={(field) =>
                onChange({
                  ...block,
                  sort: field ? { field, direction: block.sort?.direction ?? 'asc' } : undefined,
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
      <ReportFilters
        dataset={dataset}
        block={block}
        period={period}
        onChange={(filters) => onChange({ ...block, filters })}
      />
    </div>
  );
}

// ── Chart block ────────────────────────────────────────────────────────────

function ChartBlockEditor({ catalog, block, period, onChange }: BlockEditorProps) {
  const [customising, setCustomising] = useState(false);
  const dataset = catalog.datasets.find((d) => d.key === block.dataset);
  if (!dataset) return null;

  const chartType = block.chartType ?? 'BAR';
  const measures = block.measures ?? [];
  const groups = groupableFields(dataset, chartType);
  const groupField = dataset.fields.find((f) => f.key === block.groupBy?.field);
  const numbers = numberFields(dataset);
  const canCompare = chartType !== 'SCATTER' && !isOnePointChart(chartType);
  const comparison = comparisonMeasure(dataset, measures[0]);
  const problem = blockProblem(block, 'CHART', dataset);
  // Anything still to be picked lives under Customise, so it can't stay shut then.
  const showOptions = customising || problem !== null;

  const setMeasure = (index: number, value: ReportMeasure) =>
    onChange({ ...block, measures: measures.map((m, i) => (i === index ? value : m)) });

  return (
    <div className="flex flex-col gap-4">
      <DatasetField
        catalog={catalog}
        value={block.dataset}
        onChange={(next) => onChange({ ...emptyChartBlock(next, chartType), title: block.title })}
      />
      <ChartTypePicker
        dataset={dataset}
        types={catalog.chartTypes}
        value={chartType}
        onChange={(next) =>
          onChange(
            // Scatter has no grouping to carry back, so the usual starting point is used.
            chartType === 'SCATTER'
              ? { ...emptyChartBlock(dataset, next), title: block.title, filters: block.filters }
              : withChartType(dataset, block, next),
          )
        }
      />
      <ReportFilters
        dataset={dataset}
        block={block}
        period={period}
        onChange={(filters) => onChange({ ...block, filters })}
      />

      {canCompare && measures[1] ? (
        <MeasureField
          label="Compare with"
          dataset={dataset}
          value={measures[1]}
          onChange={(value) => setMeasure(1, value)}
          onRemove={() => onChange({ ...block, measures: measures.slice(0, 1) })}
        />
      ) : canCompare && comparison ? (
        <button
          type="button"
          className="self-start text-sm font-medium text-(--module-btn-bg,var(--color-brand)) hover:underline"
          onClick={() => onChange({ ...block, measures: [...measures, comparison] })}
        >
          + Compare with another measure
        </button>
      ) : null}

      <div className="flex flex-col items-start gap-1">
        <p className="text-sm text-gray-500">{problem ?? chartSummary(dataset, block)}</p>
        <button
          type="button"
          aria-expanded={showOptions}
          onClick={() => setCustomising(!showOptions)}
          className="flex items-center gap-1 text-sm font-medium text-gray-700 hover:text-gray-900"
        >
          {showOptions ? (
            <ChevronDown className="h-4 w-4" aria-hidden />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden />
          )}
          Customise
        </button>
      </div>

      {showOptions && (
        <Input
          label="Chart title (optional)"
          value={block.title ?? ''}
          maxLength={120}
          onChange={(e) => onChange({ ...block, title: e.target.value || undefined })}
        />
      )}

      {!showOptions ? null : chartType === 'SCATTER' ? (
        <>
          <SearchSelect
            label="X axis"
            size="md"
            clearable={false}
            options={numbers.map((f) => ({ value: f.key, label: f.label }))}
            value={block.scatter?.x ?? ''}
            onChange={(x) =>
              onChange({ ...block, scatter: { ...(block.scatter ?? { y: '' }), x } })
            }
          />
          <SearchSelect
            label="Y axis"
            size="md"
            clearable={false}
            options={numbers.map((f) => ({ value: f.key, label: f.label }))}
            value={block.scatter?.y ?? ''}
            onChange={(y) =>
              onChange({ ...block, scatter: { ...(block.scatter ?? { x: '' }), y } })
            }
          />
          <SearchSelect
            label="Label each point with (optional)"
            size="md"
            options={dataset.fields
              .filter((f) => f.kind === 'text' || f.kind === 'category')
              .map((f) => ({ value: f.key, label: f.label }))}
            value={block.scatter?.label ?? ''}
            onChange={(label) =>
              block.scatter &&
              onChange({ ...block, scatter: { ...block.scatter, label: label || undefined } })
            }
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <SearchSelect
              label="Group by"
              size="md"
              clearable={false}
              options={groups.map((f) => ({ value: f.key, label: f.label }))}
              value={block.groupBy?.field ?? ''}
              onChange={(field) => {
                const picked = groups.find((f) => f.key === field);
                onChange({
                  ...block,
                  groupBy: {
                    field,
                    granularity:
                      picked?.kind === 'date'
                        ? (block.groupBy?.granularity ?? defaultGranularity())
                        : undefined,
                  },
                });
              }}
            />
            {groupField?.kind === 'date' && (
              <SearchSelect
                label="Per"
                size="md"
                clearable={false}
                options={(['day', 'month', 'quarter', 'year'] as Granularity[]).map((g) => ({
                  value: g,
                  label: GRANULARITY_LABELS[g],
                }))}
                value={block.groupBy?.granularity ?? defaultGranularity()}
                onChange={(granularity) =>
                  block.groupBy &&
                  onChange({
                    ...block,
                    groupBy: { ...block.groupBy, granularity: granularity as Granularity },
                  })
                }
              />
            )}
          </div>

          {measures[0] && (
            <MeasureField
              label="Measure"
              dataset={dataset}
              value={measures[0]}
              onChange={(value) => setMeasure(0, value)}
            />
          )}
        </>
      )}
    </div>
  );
}

// ── The panel ──────────────────────────────────────────────────────────────

interface ReportBuilderPanelProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: ReportCatalog | undefined;
  /** The report on the page now; the form starts from it. */
  initial: ReportSpec | null;
  onGenerate: (spec: ReportSpec) => void;
}

export function ReportBuilderPanel({
  isOpen,
  onClose,
  catalog,
  initial,
  onGenerate,
}: ReportBuilderPanelProps) {
  const [spec, setSpec] = useState<ReportSpec | null>(null);
  /** The one chart shown in full; the rest are folded to their heading. */
  const [openChart, setOpenChart] = useState<number | null>(0);

  // Each time the panel opens it starts from the report on the page, or a fresh table.
  useEffect(() => {
    if (!isOpen || !catalog) return;
    setOpenChart(0);
    if (initial) {
      setSpec(structuredClone(initial));
      return;
    }
    const first = catalog.datasets[0];
    setSpec(first ? { type: 'TABLE', period: {}, blocks: [emptyTableBlock(first)] } : null);
    // Only on open: edits to the page's report while the panel is shut don't matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const problem =
    spec && catalog ? specProblem(spec, catalog.datasets) : 'Nothing to generate yet.';

  const changeType = (type: ReportType) => {
    if (!spec || !catalog || spec.type === type) return;
    const first =
      catalog.datasets.find((d) => d.key === spec.blocks[0]?.dataset) ?? catalog.datasets[0];
    if (!first) return;
    setOpenChart(0);
    setSpec({ ...spec, type, blocks: [newBlock(type, first)] });
  };

  const setBlock = (index: number, block: ReportBlock) =>
    spec && setSpec({ ...spec, blocks: spec.blocks.map((b, i) => (i === index ? block : b)) });

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={onClose}
      title="Generate report"
      description="Choose what to see. Everything is calculated from live data."
      width="sm:w-[960px] sm:max-w-full"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-gray-500">{problem ?? ''}</span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={!!problem}
              onClick={() => {
                if (!spec) return;
                onGenerate(spec);
                onClose();
              }}
            >
              Generate
            </Button>
          </div>
        </div>
      }
    >
      {!catalog || !spec ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : catalog.datasets.length === 0 ? (
        <p className="text-sm text-gray-500">There is no data you can report on yet.</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-bold text-gray-900">Show me</span>
            <SegmentedToggle value={spec.type} onChange={changeType} options={TYPE_OPTIONS} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <DatePicker
              label="From"
              value={spec.period.from}
              maxDate={spec.period.to}
              onChange={(from) =>
                setSpec({ ...spec, period: { ...spec.period, from: from || undefined } })
              }
            />
            <DatePicker
              label="To"
              value={spec.period.to}
              minDate={spec.period.from}
              onChange={(to) =>
                setSpec({ ...spec, period: { ...spec.period, to: to || undefined } })
              }
            />
          </div>

          {spec.type === 'TABLE' ? (
            <TableBlockEditor
              catalog={catalog}
              block={spec.blocks[0]}
              period={spec.period}
              onChange={(block) => setBlock(0, block)}
            />
          ) : (
            <>
              {spec.blocks.map((block, index) => {
                const dataset = catalog.datasets.find((d) => d.key === block.dataset);
                const open = openChart === index;
                const unfinished = blockProblem(block, 'CHART', dataset) !== null;
                return (
                  <div key={index} className={cardClass('flex flex-col gap-4 p-4')}>
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenChart(open ? null : index)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {open ? (
                          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                        )}
                        <span className="truncate text-sm font-semibold text-gray-900">
                          {block.title ||
                            [
                              `Chart ${index + 1}`,
                              dataset?.label,
                              CHART_TYPE_LABELS[block.chartType ?? 'BAR'],
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                        </span>
                        {!open && unfinished && (
                          <span className="shrink-0 text-xs text-red-600">Not finished</span>
                        )}
                      </button>
                      {spec.blocks.length > 1 && (
                        <button
                          type="button"
                          className="text-xs text-gray-500 hover:text-red-600"
                          onClick={() => {
                            setSpec({ ...spec, blocks: spec.blocks.filter((_, i) => i !== index) });
                            // Keep the same chart open when one above it goes.
                            if (openChart !== null && openChart >= index) {
                              setOpenChart(open ? null : openChart - 1);
                            }
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {open && (
                      <ChartBlockEditor
                        catalog={catalog}
                        block={block}
                        period={spec.period}
                        onChange={(next) => setBlock(index, next)}
                      />
                    )}
                  </div>
                );
              })}
              {spec.blocks.length < catalog.maxBlocksPerReport && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const dataset =
                      catalog.datasets.find((d) => d.key === spec.blocks.at(-1)?.dataset) ??
                      catalog.datasets[0];
                    setSpec({ ...spec, blocks: [...spec.blocks, emptyChartBlock(dataset)] });
                    setOpenChart(spec.blocks.length);
                  }}
                >
                  Add another chart
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </SidePanel>
  );
}
