'use client';

import { use } from 'react';
import Link from 'next/link';
import { Icons } from '@/components/atoms/icons';
import { usePermission } from '@/hooks/hr/usePermission';
import { useRedirectWhenDenied } from '@/hooks/hr/useRedirectWhenDenied';
import { useVacancyInterviewCandidates } from '@/hooks/hr/useRecruitmentInterviews';
import { Permission } from '@/lib/permissionMap';
import { pageBreadcrumb, pageContent } from '@/lib/layout';
import { InterviewCandidatesTable } from '@/components/organisms/hr/recruitment/InterviewCandidatesTable';

export default function VacancyInterviewsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; vacancyId: string }>;
}) {
  const { tenantSlug, vacancyId } = use(params);
  const listPath = `/${tenantSlug}/hr/recruitment/interviews`;
  const canView = usePermission(Permission.READ_RECRUITMENT_CANDIDATES);
  useRedirectWhenDenied(canView === false, `/${tenantSlug}/hr/recruitment`);
  const { data, isLoading } = useVacancyInterviewCandidates(vacancyId);

  if (!canView) return null;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageBreadcrumb} shrink-0`}>
        <nav className="flex items-center gap-2 text-sm text-gray-400">
          <Link href={listPath} className="hover:text-gray-700 transition-colors">
            Interviews
          </Link>
          <Icons.ChevronRight className="w-5 h-5" />
          <span className="text-gray-700 font-medium">{data.title ?? 'Job opening'}</span>
        </nav>
      </div>
      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col`}>
        <InterviewCandidatesTable
          candidates={data.candidates}
          isLoading={isLoading}
          basePath={`${listPath}/${vacancyId}`}
        />
      </div>
    </div>
  );
}
