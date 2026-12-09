'use client';

import { useMemo, useState } from 'react';
import { useLoadingRouter as useRouter } from '@/hooks/useLoadingRouter';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { Avatar } from '@/components/atoms/Avatar';
import { Badge } from '@/components/atoms/Badge';
import { formatDate, formatTime } from '@/lib/formatters';
import type { InterviewCandidateRow } from '@/types/recruitment';

const SINGLE_PAGE = { currentPage: 1, totalPages: 1, onPageChange: () => {} };

const columns: Column<InterviewCandidateRow>[] = [
  {
    key: 'name',
    label: 'Candidate',
    width: 'minmax(200px, 1.5fr)',
    render: (row) => (
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={row.name} size="sm" />
        <span className="font-medium text-gray-900 truncate">{row.name}</span>
      </div>
    ),
  },
  {
    key: 'upcoming',
    label: 'Upcoming',
    width: '120px',
    render: (row) => <span className="text-sm text-gray-600">{row.upcoming}</span>,
  },
  {
    key: 'completed',
    label: 'Completed',
    width: '120px',
    render: (row) => <span className="text-sm text-gray-600">{row.completed}</span>,
  },
  {
    key: 'next',
    label: 'Next Interview',
    width: '200px',
    render: (row) => (
      <span className="text-sm text-gray-600">
        {row.nextAt ? `${formatDate(row.nextAt)}, ${formatTime(row.nextAt)}` : '—'}
      </span>
    ),
  },
  {
    key: 'status',
    label: 'Status',
    width: '130px',
    render: (row) =>
      row.upcoming > 0 ? (
        <Badge label="Upcoming" variant="info" />
      ) : (
        <Badge label="Done" variant="neutral" />
      ),
  },
];

/** Level 2: the candidates with interviews under one job opening. */
export function InterviewCandidatesTable({
  candidates,
  isLoading,
  basePath,
}: {
  candidates: InterviewCandidateRow[];
  isLoading: boolean;
  /** Path of this job opening's page; a candidate opens at `${basePath}/${id}`. */
  basePath: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const rows = useMemo(
    () => candidates.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase())),
    [candidates, search],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      isLoading={isLoading}
      searchPlaceholder="Search candidates..."
      searchValue={search}
      onSearch={setSearch}
      onRowClick={(row) => router.push(`${basePath}/${row.id}`)}
      emptyMessage="No candidates with interviews"
      noInternalScroll
      {...SINGLE_PAGE}
    />
  );
}
