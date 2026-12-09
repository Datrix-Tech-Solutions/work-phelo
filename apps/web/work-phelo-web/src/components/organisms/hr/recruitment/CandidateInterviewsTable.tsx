'use client';

import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { Badge, BadgeProps } from '@/components/atoms/Badge';
import { formatDate, formatTime } from '@/lib/formatters';
import type { InterviewListItem, InterviewMode, InterviewStatus } from '@/types/recruitment';

const SINGLE_PAGE = { currentPage: 1, totalPages: 1, onPageChange: () => {} };

const MODE_LABELS: Record<InterviewMode, string> = {
  VIDEO: 'Video',
  PHONE: 'Phone',
  IN_PERSON: 'On-site',
};
const STATUS_VARIANT: Record<InterviewStatus, BadgeProps['variant']> = {
  SCHEDULED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};
const STATUS_LABEL: Record<InterviewStatus, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const columns: Column<InterviewListItem>[] = [
  {
    key: 'when',
    label: 'Date & Time',
    width: '200px',
    render: (row) => (
      <span className="text-sm text-gray-900">
        {formatDate(row.scheduledAt)}, {formatTime(row.scheduledAt)}
      </span>
    ),
  },
  {
    key: 'title',
    label: 'Interview',
    width: 'minmax(160px, 1fr)',
    render: (row) => <span className="text-sm text-gray-600">{row.title}</span>,
  },
  {
    key: 'mode',
    label: 'Mode',
    width: '100px',
    render: (row) => <span className="text-sm text-gray-600">{MODE_LABELS[row.mode]}</span>,
  },
  {
    key: 'duration',
    label: 'Duration',
    width: '100px',
    render: (row) => <span className="text-sm text-gray-600">{row.durationMinutes} min</span>,
  },
  {
    key: 'interviewers',
    label: 'Interviewers',
    width: 'minmax(160px, 1fr)',
    render: (row) => (
      <span className="text-sm text-gray-600 truncate">{row.interviewers.join(', ') || '—'}</span>
    ),
  },
  {
    key: 'finalRating',
    label: 'Final Rating',
    width: '120px',
    render: (row) => (
      <span className="text-sm font-medium text-gray-900">
        {row.finalRating != null ? `${row.finalRating.toFixed(1)} / 5` : '—'}
      </span>
    ),
  },
  {
    key: 'status',
    label: 'Status',
    width: '120px',
    render: (row) => (
      <Badge label={STATUS_LABEL[row.status]} variant={STATUS_VARIANT[row.status]} />
    ),
  },
];

/** Level 3: one candidate's interviews. */
export function CandidateInterviewsTable({
  interviews,
  isLoading,
  emptyMessage = 'No interviews',
  onSelect,
}: {
  interviews: InterviewListItem[];
  isLoading: boolean;
  emptyMessage?: string;
  /** Called with the interview whose row was clicked. */
  onSelect: (interview: InterviewListItem) => void;
}) {
  return (
    <DataTable
      columns={columns}
      data={interviews}
      isLoading={isLoading}
      onRowClick={onSelect}
      emptyMessage={emptyMessage}
      noInternalScroll
      {...SINGLE_PAGE}
    />
  );
}
