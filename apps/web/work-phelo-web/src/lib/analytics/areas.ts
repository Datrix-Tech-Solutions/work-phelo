import {
  MAX_MEASURES,
  MAX_PIVOT_VALUES,
  chartTypeProblem,
  defaultGranularity,
  emptyChartBlock,
  emptyPivotBlock,
  emptyTableBlock,
  fieldsBesidePeople,
  isOnePointChart,
  pivotValuesOf,
  withChartType,
} from '@/lib/hr/reportBuilder';
import {
  Aggregation,
  COUNT_FIELD,
  ChartType,
  EMPLOYEE_FILTER,
  Granularity,
  ReportBlock,
  ReportCatalogDataset,
  ReportCatalogField,
  ReportMeasure,
} from '@/types/reports';

/**
 * How an analysis is set up, PivotTable style: fields are put in areas. Rows say what is
 * grouped down the side (a bar, slice or line point each), Columns what is split across the top,
 * Values what is worked out for each group. A list of records only has Fields.
 *
 * Everything here is plain functions over a block, so the same block a saved report holds is
 * what the builder edits, and the rules can be checked without a screen.
 */

export type Visualization = 'LIST' | 'PIVOT' | ChartType;

export type AreaName = 'fields' | 'rows' | 'columns' | 'values' | 'x' | 'y' | 'label';

/** A thing that can be put in an area: a real field, or one of the two the engine makes up. */
export interface Pickable {
  key: string;
  label: string;
  /** `count` is "number of records"; `person` is the employee (or rep) a record belongs to. */
  kind: ReportCatalogField['kind'] | 'count' | 'person';
  aggregations: Aggregation[];
}

const NUMBER_AGGREGATIONS: Aggregation[] = ['sum', 'avg', 'min', 'max'];

/** What a field can be worked out as; an older service that doesn't say gets numbers only. */
const aggregationsOf = (field: ReportCatalogField): Aggregation[] =>
  field.aggregations ?? (field.kind === 'number' ? NUMBER_AGGREGATIONS : []);

export function pickables(dataset: ReportCatalogDataset): Pickable[] {
  return [
    {
      key: COUNT_FIELD,
      label: 'Number of records',
      kind: 'count',
      aggregations: ['count'],
    },
    ...(dataset.byEmployee
      ? [
          {
            key: EMPLOYEE_FILTER,
            label: dataset.personLabel ?? 'Employee',
            kind: 'person' as const,
            aggregations: ['distinct' as const],
          },
        ]
      : []),
    ...fieldsBesidePeople(dataset, dataset.fields).map((field) => ({
      key: field.key,
      label: field.label,
      kind: field.kind,
      // Two people can share a name, so names are listed but never counted as people.
      aggregations: field.key === dataset.personField ? [] : aggregationsOf(field),
    })),
  ];
}

export const visualizationOf = (block: ReportBlock): Visualization =>
  block.chartType ?? (block.pivot ? 'PIVOT' : 'LIST');

/** The areas a visualisation has, in the order they are shown. Filters belong to all of them. */
export function areasFor(viz: Visualization): AreaName[] {
  if (viz === 'LIST') return ['fields'];
  if (viz === 'PIVOT') return ['rows', 'columns', 'values'];
  if (viz === 'SCATTER') return ['x', 'y', 'label'];
  if (viz === 'KPI') return ['values'];
  return ['rows', 'values'];
}

/** How many an area holds. Pies and the like take one value; a lone value replaces the last. */
export function areaLimit(block: ReportBlock, area: AreaName): number {
  const viz = visualizationOf(block);
  switch (area) {
    case 'fields':
      return 20;
    case 'values':
      if (isOnePointChart(block.chartType) || block.chartType === 'KPI') return 1;
      // Something across the top leaves room for one value only.
      if (viz === 'PIVOT') return block.pivot?.columns ? 1 : MAX_PIVOT_VALUES;
      return MAX_MEASURES;
    default:
      return 1;
  }
}

// ── Reading a block ─────────────────────────────────────────────────────────

const named = <T extends { field: string }>(grouping: T | undefined) =>
  grouping?.field ? grouping : undefined;

export const rowsOf = (block: ReportBlock) => named(block.pivot ? block.pivot.rows : block.groupBy);

export const columnsOf = (block: ReportBlock) => named(block.pivot?.columns);

export const valuesOf = (block: ReportBlock): ReportMeasure[] =>
  block.pivot ? pivotValuesOf(block.pivot) : (block.measures ?? []);

/** The one field an x, y or label area holds, if any. */
export const scatterFieldOf = (block: ReportBlock, area: 'x' | 'y' | 'label') =>
  block.scatter?.[area] || undefined;

// ── What an area will take ──────────────────────────────────────────────────

/** Why a field can't go in an area, or null when it can. */
export function areaProblem(block: ReportBlock, area: AreaName, field: Pickable): string | null {
  const viz = visualizationOf(block);
  switch (area) {
    case 'fields':
      return field.kind === 'count' || field.kind === 'person'
        ? 'Only fields of the data can be listed.'
        : null;
    case 'rows':
      if (viz === 'KPI') return 'A single figure is not grouped.';
      if (field.kind === 'count') return 'Records are counted, not grouped.';
      if (field.kind === 'number' || field.kind === 'text') {
        return `${field.label} has too many different values to group by.`;
      }
      if (field.kind === 'person' && viz !== 'PIVOT') {
        return 'People can only be rows of a summary table.';
      }
      if ((viz === 'LINE' || viz === 'AREA') && field.kind !== 'date') {
        return 'Line and area charts run along a date.';
      }
      return null;
    case 'columns':
      if (viz !== 'PIVOT') return 'Only a summary table has columns.';
      if (field.kind === 'person') return 'People can only be rows.';
      if (field.kind !== 'category' && field.kind !== 'date') {
        return `${field.label} can't be put across the top.`;
      }
      return null;
    case 'values':
      return field.aggregations.length > 0 ? null : `${field.label} can't be added up or counted.`;
    case 'x':
    case 'y':
      return field.kind === 'number' ? null : 'An axis needs a number.';
    case 'label':
      return field.kind === 'text' || field.kind === 'category'
        ? null
        : 'Points are labelled with text or a category.';
  }
}

/** The area a click on a field puts it in, for those who don't drag. */
export function defaultArea(block: ReportBlock, field: Pickable): AreaName | null {
  const viz = visualizationOf(block);
  const fits = (area: AreaName) => areaProblem(block, area, field) === null;

  if (viz === 'LIST') return fits('fields') ? 'fields' : null;
  if (viz === 'SCATTER') {
    if (fits('x') && !scatterFieldOf(block, 'x')) return 'x';
    if (fits('y') && !scatterFieldOf(block, 'y')) return 'y';
    if (fits('x')) return 'x';
    return fits('label') ? 'label' : null;
  }
  // Numbers are what is worked out; anything that can only group goes down the side first,
  // then across the top of a summary, and after that takes the place of the rows.
  if (field.kind === 'number' || field.kind === 'count') return 'values';
  if (fits('rows') && !rowsOf(block)) return 'rows';
  if (viz === 'PIVOT' && fits('columns') && !columnsOf(block)) return 'columns';
  if (fits('rows')) return 'rows';
  return fits('values') ? 'values' : null;
}

const groupingFor = (field: Pickable) => ({
  field: field.key,
  granularity: field.kind === 'date' ? defaultGranularity() : undefined,
});

const setRows = (block: ReportBlock, rows: ReturnType<typeof groupingFor> | undefined) =>
  block.pivot
    ? { ...block, pivot: { ...block.pivot, rows: rows ?? { field: '' } } }
    : { ...block, groupBy: rows };

const setValues = (block: ReportBlock, values: ReportMeasure[]): ReportBlock =>
  block.pivot
    ? { ...block, pivot: { ...block.pivot, value: undefined, values } }
    : { ...block, measures: values };

export const measureFor = (field: Pickable): ReportMeasure => ({
  field: field.key,
  aggregation: field.aggregations[0] ?? 'sum',
});

const sameMeasure = (a: ReportMeasure, b: ReportMeasure) =>
  a.field === b.field && a.aggregation === b.aggregation;

export type Placed =
  | { block: ReportBlock; problem?: undefined }
  | { problem: string; block?: undefined };

/** Puts a field in an area, or says why it can't go. */
export function place(block: ReportBlock, area: AreaName, field: Pickable): Placed {
  const problem = areaProblem(block, area, field);
  if (problem) return { problem };

  switch (area) {
    case 'fields': {
      const columns = block.columns ?? [];
      if (columns.includes(field.key)) return { problem: `${field.label} is already shown.` };
      if (columns.length >= areaLimit(block, area)) {
        return { problem: `A list can show at most ${areaLimit(block, area)} fields.` };
      }
      return { block: { ...block, columns: [...columns, field.key] } };
    }
    case 'rows': {
      if (block.pivot?.columns?.field === field.key) {
        return { problem: `${field.label} is already across the top.` };
      }
      return { block: setRows(block, groupingFor(field)) };
    }
    case 'columns': {
      if (block.pivot?.rows.field === field.key) {
        return { problem: `${field.label} is already down the side.` };
      }
      if (!block.pivot) return { problem: 'Only a summary table has columns.' };
      const values = valuesOf(block).slice(0, 1);
      return {
        block: {
          ...block,
          pivot: { ...block.pivot, columns: groupingFor(field), value: undefined, values },
        },
      };
    }
    case 'values': {
      const next = measureFor(field);
      const current = valuesOf(block);
      if (current.some((m) => sameMeasure(m, next))) {
        return { problem: `${field.label} is already a value.` };
      }
      const limit = areaLimit(block, 'values');
      // A single place is changed, not filled up and then refused.
      if (limit === 1) return { block: setValues(block, [next]) };
      if (current.length >= limit) {
        return { problem: `There can be at most ${limit} values.` };
      }
      return { block: setValues(block, [...current, next]) };
    }
    case 'x':
    case 'y':
    case 'label': {
      const other = area === 'x' ? 'y' : area === 'y' ? 'x' : null;
      if (other && scatterFieldOf(block, other) === field.key) {
        return { problem: 'Each axis needs a different field.' };
      }
      const scatter = { x: '', y: '', ...block.scatter, [area]: field.key };
      return { block: { ...block, scatter } };
    }
  }
}

/** Takes the item at `index` out of an area. Single-field areas ignore the index. */
export function remove(block: ReportBlock, area: AreaName, index = 0): ReportBlock {
  switch (area) {
    case 'fields': {
      const columns = (block.columns ?? []).filter((_, i) => i !== index);
      const sort = block.sort && columns.includes(block.sort.field) ? block.sort : undefined;
      return { ...block, columns, sort };
    }
    case 'rows':
      return setRows(block, undefined);
    case 'columns':
      return block.pivot ? { ...block, pivot: { ...block.pivot, columns: undefined } } : block;
    case 'values':
      return setValues(
        block,
        valuesOf(block).filter((_, i) => i !== index),
      );
    case 'x':
    case 'y':
      return { ...block, scatter: { x: '', y: '', ...block.scatter, [area]: '' } };
    case 'label':
      return block.scatter ? { ...block, scatter: { ...block.scatter, label: undefined } } : block;
  }
}

export const setAggregation = (
  block: ReportBlock,
  index: number,
  aggregation: Aggregation,
): ReportBlock =>
  setValues(
    block,
    valuesOf(block).map((m, i) => (i === index ? { ...m, aggregation } : m)),
  );

export function setGranularity(
  block: ReportBlock,
  area: 'rows' | 'columns',
  granularity: Granularity,
): ReportBlock {
  if (area === 'rows') {
    const rows = rowsOf(block);
    return rows ? setRows(block, { ...rows, granularity }) : block;
  }
  const columns = columnsOf(block);
  return block.pivot && columns
    ? { ...block, pivot: { ...block.pivot, columns: { ...columns, granularity } } }
    : block;
}

// ── Changing how it is shown ────────────────────────────────────────────────

/** Why a visualisation can't be used with this data, or null when it can. */
export function visualizationProblem(
  dataset: ReportCatalogDataset,
  viz: Visualization,
): string | null {
  if (viz === 'LIST') return null;
  if (viz === 'PIVOT') {
    const groupable =
      dataset.byEmployee || dataset.fields.some((f) => f.kind === 'category' || f.kind === 'date');
    return groupable ? null : 'Nothing to group by';
  }
  return chartTypeProblem(dataset, viz);
}

/**
 * The same analysis shown another way. What carries over does: the rows become the groups of a
 * chart, the values its measures, and the filters and title stay. What the new way can't hold
 * (columns on a chart, people as the groups of a chart) is dropped; nothing is made up.
 */
export function switchVisualization(
  dataset: ReportCatalogDataset,
  block: ReportBlock,
  to: Visualization,
): ReportBlock {
  if (visualizationOf(block) === to) return block;
  const out = switchedTo(dataset, block, to);
  // How it is sized and shown goes with the analysis, whatever it is turned into.
  return {
    ...out,
    ...(block.layout ? { layout: block.layout } : {}),
    ...(block.display ? { display: block.display } : {}),
  };
}

function switchedTo(
  dataset: ReportCatalogDataset,
  block: ReportBlock,
  to: Visualization,
): ReportBlock {
  const from = visualizationOf(block);
  if (from === to) return block;
  const keep = {
    title: block.title,
    filters: block.filters,
    layout: block.layout,
    display: block.display,
  };

  if (to === 'LIST') return { ...emptyTableBlock(dataset), ...keep };
  if (to === 'SCATTER') return { ...emptyChartBlock(dataset, 'SCATTER'), ...keep };

  const rows = from === 'LIST' || from === 'SCATTER' ? undefined : rowsOf(block);
  const values = from === 'LIST' || from === 'SCATTER' ? [] : valuesOf(block);

  if (to === 'PIVOT') {
    const start = emptyPivotBlock(dataset);
    const columns = columnsOf(block);
    return {
      ...start,
      ...keep,
      pivot: {
        rows: rows ?? start.pivot!.rows,
        ...(columns ? { columns } : {}),
        values: values.length
          ? values.slice(0, columns ? 1 : MAX_PIVOT_VALUES)
          : pivotValuesOf(start.pivot!),
      },
    };
  }

  // A chart. People can only be the rows of a summary, so they are not carried over.
  const group = rows && rows.field !== EMPLOYEE_FILTER ? rows : undefined;
  if (!group && !values.length) return { ...emptyChartBlock(dataset, to), ...keep };
  const start = emptyChartBlock(dataset, to);
  return withChartType(
    dataset,
    {
      dataset: block.dataset,
      ...keep,
      groupBy: group ?? start.groupBy,
      measures: values.length ? values : start.measures,
    },
    to,
  );
}

// ── Dropdown builder ────────────────────────────────────────────────────────

/** Fields that can go in an area, for a dropdown. Leaves out what is already used elsewhere. */
export function optionsFor(block: ReportBlock, area: AreaName, fields: Pickable[]): Pickable[] {
  const rows = rowsOf(block)?.field;
  const columns = columnsOf(block)?.field;
  return fields.filter((field) => {
    if (areaProblem(block, area, field) !== null) return false;
    // Something can't be both down the side and across the top.
    if (area === 'rows') return field.key !== columns;
    if (area === 'columns') return field.key !== rows;
    return true;
  });
}

/**
 * What a value can be, given the rows (and columns) chosen. Counting how many different
 * departments there are in each department is always one, so the field a table is grouped by is
 * not offered as something to count. `index` is the value being changed, so it can keep its own
 * field; the other values already in use are left out.
 */
export function valueOptions(block: ReportBlock, fields: Pickable[], index?: number): Pickable[] {
  const grouped = new Set([rowsOf(block)?.field, columnsOf(block)?.field]);
  const others = new Set(
    valuesOf(block)
      .filter((_, i) => i !== index)
      .map((m) => m.field),
  );
  return fields.filter(
    (field) =>
      areaProblem(block, 'values', field) === null &&
      !grouped.has(field.key) &&
      !others.has(field.key),
  );
}

/** Changes which field value number `index` works out, keeping how, when the new field allows it. */
export function setValueField(block: ReportBlock, index: number, field: Pickable): ReportBlock {
  const current = valuesOf(block)[index];
  const aggregation =
    current && field.aggregations.includes(current.aggregation)
      ? current.aggregation
      : (field.aggregations[0] ?? 'sum');
  return setValues(
    block,
    valuesOf(block).map((m, i) => (i === index ? { field: field.key, aggregation } : m)),
  );
}

/** A value to add next: the first field that is still on offer. */
export function nextValue(block: ReportBlock, fields: Pickable[]): ReportMeasure | null {
  const first = valueOptions(block, fields)[0];
  return first ? measureFor(first) : null;
}

export const addValue = (block: ReportBlock, measure: ReportMeasure): ReportBlock =>
  setValues(block, [...valuesOf(block), measure]);

/**
 * Rows changed. A value that only counted the old grouping field is no longer sensible, so it
 * goes; with nothing left the first sensible value takes its place.
 */
export function setRowsField(block: ReportBlock, field: Pickable, fields: Pickable[]): ReportBlock {
  const placed = place(block, 'rows', field).block ?? block;
  const kept = valuesOf(placed).filter((m) => m.field !== field.key);
  const next = setValues(placed, kept);
  if (kept.length > 0) return next;
  const first = nextValue(next, fields);
  return first ? setValues(next, [first]) : next;
}
