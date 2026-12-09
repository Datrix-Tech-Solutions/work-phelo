'use client';

import { CalendarClock } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LeaveBalance, LeaveRequest } from '@/types/hr';

function formatRange(start: string, end: string) {
  const s = new Date(start);
  const e = new Date(end);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  const startStr = s.toLocaleDateString('en-GB', sameMonth ? { day: 'numeric' } : opts);
  const endStr = e.toLocaleDateString('en-GB', { ...opts, year: 'numeric' });
  return `${startStr} – ${endStr}`;
}

function backOn(endIso: string) {
  const back = new Date(endIso);
  back.setDate(back.getDate() + 1);
  return back.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Distinct per-leave accents — kept neutral at rest, revealed on hover as
// a surface tint, border and shadow. Full class strings so Tailwind keeps them.
const ACCENTS = [
  'hover:border-blue-300 hover:bg-blue-50/60 hover:shadow-blue-100',
  'hover:border-sky-300 hover:bg-sky-50/60 hover:shadow-sky-100',
  'hover:border-cyan-300 hover:bg-cyan-50/60 hover:shadow-cyan-100',
  'hover:border-teal-300 hover:bg-teal-50/60 hover:shadow-teal-100',
  'hover:border-emerald-300 hover:bg-emerald-50/60 hover:shadow-emerald-100',
  'hover:border-indigo-300 hover:bg-indigo-50/60 hover:shadow-indigo-100',
  'hover:border-violet-300 hover:bg-violet-50/60 hover:shadow-violet-100',
  'hover:border-purple-300 hover:bg-purple-50/60 hover:shadow-purple-100',
];

function accentFor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return ACCENTS[hash % ACCENTS.length];
}

interface LeaveBalanceCardsProps {
  /** Balances to show, already narrowed to the eligible leave types */
  eligible: LeaveBalance[];
  /** One employee's leave requests — drives the current / upcoming leave card */
  requests: LeaveRequest[];
  /** Makes the balance cards clickable */
  onSelect?: (leaveTypeId: string) => void;
}

/** A scrolling row: the current or upcoming leave, then one card per leave balance. */
export function LeaveBalanceCards({ eligible, requests, onSelect }: LeaveBalanceCardsProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  // A leave already in progress takes priority over "upcoming" — it isn't upcoming anymore.
  const currentLeave: LeaveRequest | undefined = requests.find(
    (r) =>
      r.status === 'APPROVED' &&
      r.startDate.slice(0, 10) <= todayIso &&
      r.endDate.slice(0, 10) >= todayIso,
  );
  const nextLeave: LeaveRequest | undefined = currentLeave
    ? undefined
    : [...requests]
        .filter((r) => r.status === 'APPROVED' && r.startDate.slice(0, 10) >= todayIso)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const leave = currentLeave ?? nextLeave;
  const isCurrent = Boolean(currentLeave);

  return (
    <div className="overflow-x-auto">
      <div
        className="flex items-start gap-4 px-6 py-5"
        style={{ width: 'max-content', minWidth: '100%' }}
      >
        <div className="w-60 h-24 shrink-0 overflow-hidden flex flex-col gap-2 p-4 rounded-2xl border border-gray-200 bg-white">
          <div className="flex items-start justify-between gap-2">
            <p
              className={`text-sm font-semibold truncate ${
                leave ? 'text-gray-900' : 'text-gray-400'
              }`}
            >
              {leave ? leave.leaveTypeName : 'No leave scheduled'}
            </p>
            <span
              className={`flex items-center gap-1 text-xs shrink-0 font-semibold ${
                isCurrent
                  ? 'text-purple-600'
                  : leave
                    ? 'text-(--module-btn-bg,var(--color-brand))'
                    : 'text-gray-400'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              {isCurrent ? 'On Leave' : 'Upcoming Leave'}
            </span>
          </div>

          <p className="text-xs text-gray-500 truncate">
            {leave ? formatRange(leave.startDate, leave.endDate) : '—'}
          </p>

          <p
            className={`text-xs font-semibold truncate ${
              leave ? (isCurrent ? 'text-purple-600' : 'text-brand') : 'text-gray-300'
            }`}
          >
            {leave ? `back ${backOn(leave.endDate)}` : '—'}
          </p>
        </div>

        {eligible.length === 0 ? (
          <p className="w-60 shrink-0 self-center text-sm text-gray-400">
            No eligible leave types.
          </p>
        ) : (
          eligible.map((balance) => {
            const pct =
              balance.entitled > 0 ? Math.min(100, (balance.used / balance.entitled) * 100) : 0;
            const cardClasses =
              'w-60 h-24 shrink-0 overflow-hidden text-left flex flex-col gap-2 p-4 rounded-2xl border border-gray-200 bg-white';
            const content = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-900 truncate">
                    {balance.leaveTypeName}
                  </p>
                  <span className="text-xs text-gray-400 shrink-0">{balance.entitled} days/yr</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand rounded-full transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500">
                    <span className="font-semibold text-gray-900">{balance.remaining}</span>{' '}
                    {balance.isAccrued ? 'available' : 'remaining'}
                  </span>
                  <span className="text-gray-400">{balance.used} used</span>
                </div>
                {(balance.pending > 0 || balance.carriedOver > 0) && (
                  <p className="text-xs truncate">
                    {balance.pending > 0 && (
                      <span className="text-orange-500">
                        {balance.pending} day{balance.pending !== 1 ? 's' : ''} pending
                      </span>
                    )}
                    {balance.pending > 0 && balance.carriedOver > 0 && (
                      <span className="text-gray-300"> · </span>
                    )}
                    {balance.carriedOver > 0 && (
                      <span className="text-blue-500">{balance.carriedOver} carried over</span>
                    )}
                  </p>
                )}
              </>
            );
            return onSelect ? (
              <button
                key={balance.leaveTypeId}
                type="button"
                onClick={() => onSelect(balance.leaveTypeId)}
                className={cn(
                  cardClasses,
                  'transition-all hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  accentFor(balance.leaveTypeId),
                )}
              >
                {content}
              </button>
            ) : (
              <div key={balance.leaveTypeId} className={cardClasses}>
                {content}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
