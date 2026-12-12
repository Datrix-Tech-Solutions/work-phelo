'use client';

import { Skeleton } from '@/components/atoms/Skeleton';
import { useFilterCaption, useRunReportBlock } from '@/hooks/hr/useReports';
import { apiErrorMessage } from '@/lib/apiError';
import { pivotValuesOf } from '@/lib/hr/reportBuilder';
import { cardClass, cn } from '@/lib/utils';
import { ReportBlock, ReportPeriod } from '@/types/reports';

const formatNumber = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('en-GB', { maximumFractionDigits: 2 });

const CELL = 'whitespace-nowrap px-3 py-2 text-right tabular-nums';
// The names stay put while the figures scroll sideways.
const SIDE = 'sticky left-0 whitespace-nowrap bg-white px-3 py-2 text-left';

interface ReportPivotBlockProps {
  block: ReportBlock;
  period: ReportPeriod;
}

/** A table report summed up by rows and columns, with totals. */
export function ReportPivotBlock({ block, period }: ReportPivotBlockProps) {
  const { data, isLoading, isError, error } = useRunReportBlock('TABLE', block, period);
  const result = data?.type === 'PIVOT' ? data : null;
  const filtered = useFilterCaption(block, period);

  if (isError) {
    return (
      <p className="text-sm text-gray-500">
        {apiErrorMessage(error, 'This table could not be loaded.')}
      </p>
    );
  }
  if (isLoading || !result) return <Skeleton className="h-40 w-full" />;

  // Adding up only describes counts and totals; an average of everything isn't a "total".
  const separate = result.valuesAreColumns === true;
  const aggregation = block.pivot ? pivotValuesOf(block.pivot)[0]?.aggregation : undefined;
  const totalLabel = aggregation === 'sum' || aggregation === 'count' ? 'Total' : 'Overall';
  const heading = [
    separate ? (result.valueLabels ?? []).join(', ') : result.valueLabel,
    `by ${result.rowLabel.toLowerCase()}`,
    result.columnLabel ? `and ${result.columnLabel.toLowerCase()}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold text-gray-900">{block.title || heading}</h3>
        {filtered && <p className="text-xs text-gray-500">Filtered: {filtered}</p>}
      </div>

      {result.rows.length === 0 ? (
        <p className="text-sm text-gray-500">No records match this selection.</p>
      ) : (
        <div className={cardClass('overflow-x-auto p-0')}>
          <table className="w-full border-collapse text-sm text-gray-900">
            <thead>
              <tr className="border-b border-gray-200">
                <th scope="col" className={cn(SIDE, 'font-semibold')}>
                  {result.rowLabel}
                </th>
                {result.columns.map((column) => (
                  <th key={column} scope="col" className={cn(CELL, 'font-semibold')}>
                    {column}
                  </th>
                ))}
                {!separate && (
                  <th scope="col" className={cn(CELL, 'font-bold')}>
                    {totalLabel}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, index) => (
                <tr key={index} className="border-b border-gray-100">
                  <th scope="row" className={cn(SIDE, 'font-normal')}>
                    {row.label}
                  </th>
                  {row.values.map((value, i) => (
                    <td key={result.columns[i]} className={CELL}>
                      {formatNumber(value)}
                    </td>
                  ))}
                  {!separate && (
                    <td className={cn(CELL, 'font-semibold')}>{formatNumber(row.total)}</td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-gray-200 font-bold">
                <th scope="row" className={SIDE}>
                  {separate ? 'All' : totalLabel}
                </th>
                {result.totals.map((value, i) => (
                  <td key={result.columns[i]} className={CELL}>
                    {formatNumber(value)}
                  </td>
                ))}
                {!separate && <td className={CELL}>{formatNumber(result.total)}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {(result.cut.rows || result.cut.columns) && (
        <p className="text-xs text-amber-600">
          Not all{' '}
          {result.cut.rows && result.cut.columns
            ? 'rows and columns'
            : result.cut.rows
              ? 'rows'
              : 'columns'}{' '}
          fit, though the totals include everything. Add a filter or shorten the dates to see the
          rest.
        </p>
      )}
      {result.truncated && (
        <p className="text-xs text-amber-600">
          Only the first part of a very large dataset was read, so these figures may be incomplete.
        </p>
      )}
    </div>
  );
}
