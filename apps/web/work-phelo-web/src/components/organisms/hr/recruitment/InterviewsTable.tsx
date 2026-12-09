'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { useLoadingRouter as useRouter } from '@/hooks/useLoadingRouter';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { useInterviewVacancies } from '@/hooks/hr/useRecruitmentInterviews';
import { formatDate, formatTime } from '@/lib/formatters';
import type { InterviewVacancyRow } from '@/types/recruitment';

/** The overview comes as one page of up to 100 job openings. */
const SINGLE_PAGE = { currentPage: 1, totalPages: 1, onPageChange: () => {} };

const columns: Column<InterviewVacancyRow>[] = [
  {
    key: 'title',
    label: 'Job Opening',
    width: 'minmax(200px, 1.5fr)',
    render: (row) => <span className="font-medium text-gray-900 truncate">{row.title}</span>,
  },
  {
    key: 'candidates',
    label: 'Candidates',
    width: '120px',
    render: (row) => <span className="text-sm text-gray-600">{row.candidates}</span>,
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
];

/** Level 1: job openings that have interviews. Opening one lists its candidates. */
export function InterviewsTable() {
  const params = useParams<{ tenantSlug: string }>();
  const router = useRouter();
  const { data, isLoading } = useInterviewVacancies();
  const [search, setSearch] = useState('');

  const rows = useMemo(
    () => data.filter((r) => r.title.toLowerCase().includes(search.trim().toLowerCase())),
    [data, search],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      isLoading={isLoading}
      searchPlaceholder="Search job openings..."
      searchValue={search}
      onSearch={setSearch}
      onRowClick={(row) => router.push(`/${params.tenantSlug}/hr/recruitment/interviews/${row.id}`)}
      emptyMessage="No interviews found"
      noInternalScroll
      {...SINGLE_PAGE}
    />
  );
}
