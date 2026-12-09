'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Icons } from '@/components/atoms/icons';
import { usePermission } from '@/hooks/hr/usePermission';
import { useRedirectWhenDenied } from '@/hooks/hr/useRedirectWhenDenied';
import { useCandidateInterviewList } from '@/hooks/hr/useRecruitmentInterviews';
import { Permission } from '@/lib/permissionMap';
import { pageBreadcrumb, pagePx, pageContent } from '@/lib/layout';
import { CandidateInterviewBanner } from '@/components/molecules/hr/recruitment/CandidateInterviewBanner';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { InterviewWorkspace } from '@/components/organisms/hr/recruitment/InterviewWorkspace';
import { formatDate, formatTime } from '@/lib/formatters';
import { cardClass } from '@/lib/utils';
import { CandidateInterviewsTable } from '@/components/organisms/hr/recruitment/CandidateInterviewsTable';

export default function CandidateInterviewsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; vacancyId: string; candidateId: string }>;
}) {
  const { tenantSlug, vacancyId, candidateId } = use(params);
  const listPath = `/${tenantSlug}/hr/recruitment/interviews`;
  const canView = usePermission(Permission.READ_RECRUITMENT_CANDIDATES);
  useRedirectWhenDenied(canView === false, `/${tenantSlug}/hr/recruitment`);
  const { data, isLoading } = useCandidateInterviewList(candidateId);

  const [activeTab, setActiveTab] = useState<'interviews' | 'history'>('interviews');
  // "Start" on the candidate profile opens the page with that interview preselected.
  const [pickedId, setPickedId] = useState(useSearchParams().get('interview') ?? '');
  const [historyId, setHistoryId] = useState<string | null>(null);

  if (!canView) return null;

  const upcoming = data.interviews.filter((i) => i.status === 'SCHEDULED');
  const history = data.interviews
    .filter((i) => i.status !== 'SCHEDULED')
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const currentId = upcoming.some((i) => i.id === pickedId) ? pickedId : (upcoming[0]?.id ?? '');
  const tabs = [
    { key: 'interviews', label: 'Interviews', count: upcoming.length },
    { key: 'history', label: 'History', count: history.length },
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageBreadcrumb} shrink-0`}>
        <nav className="flex items-center gap-2 text-sm text-gray-400">
          <Link href={listPath} className="hover:text-gray-700 transition-colors">
            Interviews
          </Link>
          <Icons.ChevronRight className="w-5 h-5" />
          <Link href={`${listPath}/${vacancyId}`} className="hover:text-gray-700 transition-colors">
            {data.vacancyTitle ?? 'Job opening'}
          </Link>
          <Icons.ChevronRight className="w-5 h-5" />
          <span className="text-gray-700 font-medium">{data.candidateName ?? 'Candidate'}</span>
        </nav>
      </div>
      <div className={`${pagePx} pb-4 sm:pb-6 shrink-0 relative z-20`}>
        <CandidateInterviewBanner
          color="#0047AB"
          name={data.candidateName ?? 'Candidate'}
          vacancyTitle={data.vacancyTitle}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(tab) => setActiveTab(tab as 'interviews' | 'history')}
        />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className={pageContent}>
          {activeTab === 'interviews' ? (
            upcoming.length === 0 ? (
              <p className="text-sm text-gray-500">No upcoming interviews</p>
            ) : (
              <div className="flex flex-col gap-4">
                {upcoming.length > 1 && (
                  <div className="w-72">
                    <SearchSelect
                      size="sm"
                      placeholder="Interview"
                      options={upcoming.map((i) => ({
                        value: i.id,
                        label: `${i.title}, ${formatDate(i.scheduledAt)} ${formatTime(i.scheduledAt)}`,
                      }))}
                      value={currentId}
                      onChange={setPickedId}
                    />
                  </div>
                )}
                <InterviewWorkspace
                  candidateId={candidateId}
                  interviewId={currentId}
                  tenantSlug={tenantSlug}
                />
              </div>
            )
          ) : historyId ? (
            <div className="flex flex-col gap-4">
              <button
                type="button"
                onClick={() => setHistoryId(null)}
                className="w-fit text-sm font-medium text-brand hover:underline"
              >
                Back to history
              </button>
              <InterviewWorkspace
                candidateId={candidateId}
                interviewId={historyId}
                tenantSlug={tenantSlug}
                readOnly
              />
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {data.overallRating !== null && (
                <div className={cardClass('flex items-baseline gap-3 px-5 py-3')}>
                  <span className="text-sm font-semibold text-gray-500">
                    Overall interview rating
                  </span>
                  <span className="text-xl font-bold text-gray-900">
                    {data.overallRating.toFixed(1)}
                    <span className="text-sm font-medium text-gray-400"> / 5</span>
                  </span>
                  <span className="text-sm text-gray-400">
                    across {data.ratedCount} completed{' '}
                    {data.ratedCount === 1 ? 'interview' : 'interviews'}
                  </span>
                </div>
              )}
              <CandidateInterviewsTable
                interviews={history}
                isLoading={isLoading}
                emptyMessage="No past interviews"
                onSelect={(row) => setHistoryId(row.id)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
