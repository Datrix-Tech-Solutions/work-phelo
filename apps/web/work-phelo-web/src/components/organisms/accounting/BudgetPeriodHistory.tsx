'use client';

import { useMemo } from 'react';
import { Icons } from '@/components/atoms/icons';
import { Badge } from '@/components/atoms/Badge';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { formatDateRange } from '@/lib/formatters';
import { BUDGET_STATUS_LABELS } from '@/lib/accounting/budgetPeriod';
import { useBudgetHistory } from '@/hooks';
import { BudgetDetail, BudgetPeriodSummary, BudgetStatus } from '@/types/accounting';

const STATUS_VARIANT: Record<BudgetStatus, 'neutral' | 'success' | 'info'> = {
  DRAFT: 'neutral',
  ACTIVE: 'success',
  CLOSED: 'info',
};

function fmt(amount: number, currency: string) {
  return `${currency ? `${currency} ` : ''}${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * An amount with an arrow showing whether it rose or fell against the previous period.
 * `upIsGood` colours the arrow: income rising is good, expenses rising is not.
 */
function Amount({
  value,
  previous,
  upIsGood = true,
  currency,
}: {
  value: number;
  previous?: number;
  upIsGood?: boolean;
  currency: string;
}) {
  const diff = previous === undefined ? 0 : value - previous;
  const Arrow = diff > 0 ? Icons.TrendingUp : Icons.TrendingDown;
  const tone = diff > 0 === upIsGood ? 'text-green-600' : 'text-red-600';
  return (
    <span className="inline-flex items-center justify-end gap-1.5 text-xs font-semibold text-gray-700">
      {diff !== 0 && (
        <Arrow
          className={`h-3.5 w-3.5 ${tone}`}
          aria-label={diff > 0 ? 'Up on previous period' : 'Down on previous period'}
        />
      )}
      {fmt(value, currency)}
    </span>
  );
}

/** Every period of a repeating budget, newest first. */
export function BudgetPeriodHistory({ budget }: { budget: BudgetDetail }) {
  const { data, isLoading } = useBudgetHistory(budget.id);
  const rows = useMemo(() => data ?? [], [data]);

  /** Rows run newest first, so the previous period is the next row down. */
  const previousOf = (row: BudgetPeriodSummary) => rows[rows.indexOf(row) + 1];

  const columns: Column<BudgetPeriodSummary>[] = [
    {
      key: 'period',
      label: 'Period',
      width: 'minmax(220px, 1fr)',
      render: (row) => (
        <span className="font-semibold text-gray-700">
          {formatDateRange(row.startDate, row.endDate)}
          {row.id === budget.id && (
            <span className="ml-2 text-xs font-medium text-gray-400">This period</span>
          )}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: '110px',
      render: (row) => (
        <Badge label={BUDGET_STATUS_LABELS[row.status]} variant={STATUS_VARIANT[row.status]} />
      ),
    },
    {
      key: 'incomeBudgeted',
      label: 'Income Budgeted',
      width: '150px',
      className: 'text-right',
      render: (row) => (
        <Amount
          value={row.incomeBudgeted}
          previous={previousOf(row)?.incomeBudgeted}
          upIsGood={true}
          currency={budget.currency}
        />
      ),
    },
    {
      key: 'incomeActual',
      label: 'Income Actual',
      width: '150px',
      className: 'text-right',
      render: (row) => (
        <Amount
          value={row.incomeActual}
          previous={previousOf(row)?.incomeActual}
          upIsGood={true}
          currency={budget.currency}
        />
      ),
    },
    {
      key: 'expenseBudgeted',
      label: 'Expense Budgeted',
      width: '150px',
      className: 'text-right',
      render: (row) => (
        <Amount
          value={row.expenseBudgeted}
          previous={previousOf(row)?.expenseBudgeted}
          upIsGood={false}
          currency={budget.currency}
        />
      ),
    },
    {
      key: 'expenseActual',
      label: 'Expense Actual',
      width: '150px',
      className: 'text-right',
      render: (row) => (
        <Amount
          value={row.expenseActual}
          previous={previousOf(row)?.expenseActual}
          upIsGood={false}
          currency={budget.currency}
        />
      ),
    },
    {
      key: 'net',
      label: 'Net Actual',
      width: '150px',
      className: 'text-right',
      render: (row) => {
        const net = row.incomeActual - row.expenseActual;
        const before = previousOf(row);
        return (
          <span className="inline-flex items-center justify-end gap-1.5">
            <Amount
              value={net}
              previous={before ? before.incomeActual - before.expenseActual : undefined}
              currency={budget.currency}
            />
          </span>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <DataTable
        columns={columns}
        data={rows}
        isLoading={isLoading}
        emptyMessage="No periods yet"
        currentPage={1}
        totalPages={0}
        onPageChange={() => {}}
        noInternalScroll
      />
    </div>
  );
}
