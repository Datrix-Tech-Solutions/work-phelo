import { cn } from '@/lib/utils';
import { LeaveBalance } from '@/types/hr';

interface LeaveBalanceBarProps {
  balance: LeaveBalance;
  /** Highlight that the requested days exceed the remaining balance */
  overBy?: number;
  /** Working days being applied for — drawn on the bar and summarised below it */
  requested?: number;
  /** What the summary line calls it: "This request covers…" / "This leave covers…" */
  requestedNoun?: 'request' | 'leave';
  className?: string;
}

export function LeaveBalanceBar({
  balance,
  overBy,
  requested = 0,
  requestedNoun = 'request',
  className,
}: LeaveBalanceBarProps) {
  const { entitled, used, remaining, pending, leaveTypeName } = balance;

  const usedPct = entitled > 0 ? Math.min(100, (used / entitled) * 100) : 0;
  const pendingPct = entitled > 0 ? Math.min(100 - usedPct, (pending / entitled) * 100) : 0;
  const requestedPct =
    entitled > 0
      ? Math.max(0, Math.min(100 - usedPct - pendingPct, (requested / entitled) * 100))
      : 0;
  const isOver = (overBy ?? 0) > 0;

  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 rounded-xl border bg-white p-4',
        isOver ? 'border-orange-200 bg-orange-50' : 'border-gray-200',
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-gray-800">{leaveTypeName}</span>
        <span className={cn('text-xs font-medium', isOver ? 'text-orange-600' : 'text-gray-500')}>
          {remaining} / {entitled} days {balance.isAccrued ? 'available now' : 'remaining'}
        </span>
      </div>

      {/* Bar — the track clips the segments, so they need no rounding of their own */}
      <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden flex">
        {/* Used */}
        <div className="h-full bg-brand transition-all" style={{ width: `${usedPct}%` }} />
        {/* Pending */}
        <div className="h-full bg-amber-400 transition-all" style={{ width: `${pendingPct}%` }} />
        {/* Applying for */}
        <div
          className={cn('h-full transition-all', isOver ? 'bg-orange-600' : 'bg-emerald-500')}
          style={{ width: `${requestedPct}%` }}
        />
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 flex-wrap text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-brand inline-block" />
          {used} used
        </span>
        {pending > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
            {pending} pending
          </span>
        )}
        {requested > 0 && (
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                'w-2 h-2 rounded-full inline-block',
                isOver ? 'bg-orange-600' : 'bg-emerald-500',
              )}
            />
            {requested} applying
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-gray-200 inline-block" />
          {remaining} left
        </span>
      </div>

      {requested > 0 && (
        <p className={cn('text-sm font-medium', isOver ? 'text-orange-700' : 'text-gray-800')}>
          This {requestedNoun} covers {requested} working {requested === 1 ? 'day' : 'days'}.
        </p>
      )}

      {balance.isAccrued && !isOver && (
        <p className="text-xs text-gray-500">
          You can apply for up to {remaining} {remaining === 1 ? 'day' : 'days'} now.
        </p>
      )}

      {/* Over-balance warning */}
      {isOver && (
        <p className="text-xs text-orange-600 font-medium">
          {balance.isAccrued
            ? `You can apply for up to ${remaining} ${remaining === 1 ? 'day' : 'days'} now — this ${requestedNoun} needs ${(overBy ?? 0) + remaining} days and exceeds the accrued amount.`
            : `You only have ${remaining} ${remaining === 1 ? 'day' : 'days'} available — this ${requestedNoun} needs ${(overBy ?? 0) + remaining} days.`}
        </p>
      )}
    </div>
  );
}
