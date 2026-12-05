'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { cn, cardClass } from '@/lib/utils';
import { formatDate, formatTime } from '@/lib/formatters';
import { useUserNames } from '@/hooks/inventory/useUserNames';
import { lineSettled, transferPending, type Transfer } from '@/hooks/inventory/useTransfers';

interface Stage {
  key: string;
  title: string;
  /** Shown while the step has not happened yet. */
  waiting: string;
  done: boolean;
  /** ISO date-time and the user who handled the step, when recorded. */
  at?: string | null;
  by?: string | null;
  detail?: string;
}

const formatNumber = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

/**
 * The steps a transfer goes through: placed, approved, dispatched, received. A step's counts say
 * how much of the transfer has got that far, since stock moves in several parts.
 */
export function TransferTimeline({ transfer }: { transfer: Transfer }) {
  const userName = useUserNames();

  const stages = useMemo<Stage[]>(() => {
    const requested = transfer.lines.reduce((s, l) => s + l.requestedQuantity, 0);
    const dispatched = transfer.lines.reduce((s, l) => s + l.dispatchedQuantity, 0);
    const received = transfer.lines.reduce((s, l) => s + l.receivedQuantity, 0);
    const settled = transfer.lines.reduce((s, l) => s + lineSettled(l), 0);
    const lost = transfer.lines.reduce((s, l) => s + l.damagedQuantity + l.missingQuantity, 0);
    const pending = transferPending(transfer);

    const placed: Stage = {
      key: 'placed',
      title: 'Transfer placed',
      waiting: '',
      done: true,
      at: transfer.createdAt,
      by: transfer.createdBy,
      detail: `${transfer.lines.length} ${transfer.lines.length === 1 ? 'item' : 'items'}`,
    };
    const approval: Stage =
      transfer.status === 'REJECTED'
        ? {
            key: 'approval',
            title: 'Transfer rejected',
            waiting: '',
            done: true,
            at: transfer.rejectedAt,
            by: transfer.rejectedBy,
            detail: transfer.rejectionReason ?? '',
          }
        : {
            key: 'approval',
            title: 'Transfer approved',
            waiting: 'Awaiting approval',
            done: !!transfer.approvedAt || dispatched > 0,
            at: transfer.approvedAt,
            by: transfer.approvedBy,
          };
    if (transfer.status === 'REJECTED' || transfer.status === 'CANCELLED') {
      return transfer.status === 'REJECTED'
        ? [placed, approval]
        : [
            placed,
            approval,
            { key: 'cancelled', title: 'Transfer cancelled', waiting: '', done: true },
          ];
    }
    const dispatch: Stage = {
      key: 'dispatch',
      title: 'Dispatched',
      waiting: 'Not dispatched yet',
      done: dispatched > 0,
      detail: `${formatNumber(dispatched)} of ${formatNumber(requested)} sent`,
    };
    const receive: Stage = {
      key: 'receive',
      title: transfer.status === 'CLOSED' ? 'Received and closed' : 'Received',
      waiting: dispatched > 0 ? `${formatNumber(pending)} in transit` : 'Nothing received yet',
      done: settled > 0,
      detail:
        `${formatNumber(received)} received` +
        (lost > 0 ? `, ${formatNumber(lost)} damaged or missing` : '') +
        (pending > 0 ? `, ${formatNumber(pending)} in transit` : ''),
    };
    return [placed, approval, dispatch, receive];
  }, [transfer]);

  const currentKey = stages.find((s) => !s.done)?.key;
  const finished = ['RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'].includes(transfer.status);

  return (
    <div className={cn(cardClass, 'flex flex-col gap-4 p-5')}>
      <h2 className="text-sm font-semibold text-gray-900">Timeline</h2>
      <ol className="flex overflow-x-auto">
        {stages.map((stage, index) => {
          const current = !finished && stage.key === currentKey;
          const first = index === 0;
          const last = index === stages.length - 1;
          const line = (hidden: boolean) =>
            cn(
              'h-0.5 flex-1',
              hidden ? 'bg-transparent' : stage.done ? 'bg-green-600' : 'bg-gray-200',
            );
          return (
            <li key={stage.key} className="flex min-w-44 flex-1 flex-col gap-1.5">
              <div className="flex items-center">
                <span className={line(first)} />
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]',
                    stage.done
                      ? 'border-green-600 bg-green-600 text-white'
                      : current
                        ? 'border-brand bg-white'
                        : 'border-gray-300 bg-white',
                  )}
                >
                  {stage.done && <Check size={10} strokeWidth={3.5} />}
                </span>
                <span className={line(last)} />
              </div>
              <div className="flex min-w-0 flex-col items-center px-2 text-center leading-snug">
                <span
                  className={cn(
                    'text-xs font-bold',
                    stage.done || current ? 'text-gray-900' : 'text-gray-400',
                  )}
                >
                  {stage.title}
                </span>
                {stage.done ? (
                  <div className="flex flex-col text-[11px] font-medium text-gray-500">
                    {stage.by !== undefined && (
                      <span>
                        {stage.at
                          ? `${formatDate(stage.at)}, ${formatTime(stage.at)}`
                          : 'Date not recorded'}
                        {` · ${userName(stage.by)}`}
                      </span>
                    )}
                    {stage.detail && <span className="text-gray-700">{stage.detail}</span>}
                  </div>
                ) : (
                  <span className="text-[11px] font-medium text-gray-400">{stage.waiting}</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
