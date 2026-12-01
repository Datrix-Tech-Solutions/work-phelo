import { Button } from '@/components/atoms/Button';
import { LockButton } from '@/components/molecules/hr/timesheet/LockButton';
import { Modal } from '@/components/organisms/shared/Modal';
import type { SubmittedState } from '@/hooks/hr/useSubmittedEntries';
import { formatDate } from '@/lib/formatters';
import { formatWorked, totalMinutes, workedMinutes } from '@/lib/timesheetTime';
import { TimeEntry } from '@/types/timesheet';

interface Props {
  /** YYYY-MM-DD. */
  date: string;
  employeeName: string;
  /** Everything the person logged that day. */
  entries: TimeEntry[];
  programmeNames: Map<string, string>;
  /** Entries waiting for approval or approved, which can't be changed. */
  submitted: Map<string, SubmittedState>;
  /** Only your own time can be changed or copied. */
  isOwn: boolean;
  /** A locked day can be copied from, but not changed. */
  locked: boolean;
  /** Left out for those who may not lock. */
  onToggleLock?: () => void;
  onDuplicate: () => void;
  onEdit: () => void;
  onClose: () => void;
}

/** One person's time for a day, shown and acted on as a whole. */
export function DayEntriesModal({
  date,
  employeeName,
  entries,
  programmeNames,
  submitted,
  isOwn,
  locked,
  onToggleLock,
  onDuplicate,
  onEdit,
  onClose,
}: Props) {
  const canEdit = !locked && entries.some((e) => !submitted.has(e.id));

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={formatDate(`${date}T00:00:00`)}
      description={locked ? `${employeeName} · Locked` : employeeName}
      width="max-w-xl"
      footer={
        <>
          {onToggleLock && (
            <LockButton locked={locked} className="mr-auto" onClick={onToggleLock} />
          )}
          {isOwn ? (
            <>
              <Button variant="outline" onClick={onDuplicate}>
                Duplicate
              </Button>
              {canEdit && <Button onClick={onEdit}>Edit</Button>}
            </>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          )}
        </>
      }
    >
      {/* One list: the entries down a shared time line, and the day's total closing it. */}
      <div className="mt-4">
        <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="grid grid-cols-[3rem_2px_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2.5"
            >
              <div className="flex flex-col text-right text-xs leading-tight tabular-nums">
                <span className="font-semibold text-gray-800">{entry.startTime}</span>
                <span className="text-gray-400">{entry.endTime}</span>
              </div>
              <span className="h-8 rounded-full bg-blue-500" />
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-sm font-medium text-gray-900">
                  {programmeNames.get(entry.programmeId) ?? 'Unknown project'}
                </span>
                <span className="truncate text-xs text-gray-500">
                  {entry.activity || '—'}
                  {submitted.get(entry.id) === 'pending' && (
                    <span className="font-medium text-orange-600"> · Awaiting approval</span>
                  )}
                  {submitted.get(entry.id) === 'approved' && (
                    <span className="font-medium text-green-700"> · Approved</span>
                  )}
                </span>
              </div>
              <span className="text-sm font-medium tabular-nums text-gray-700">
                {formatWorked(workedMinutes(entry))}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex justify-between gap-3 border-t border-gray-200 px-2 py-2.5">
          <span className="text-sm font-semibold text-gray-600">Total</span>
          <span className="text-sm font-bold tabular-nums text-gray-900">
            {formatWorked(totalMinutes(entries))}
          </span>
        </div>
      </div>
    </Modal>
  );
}
