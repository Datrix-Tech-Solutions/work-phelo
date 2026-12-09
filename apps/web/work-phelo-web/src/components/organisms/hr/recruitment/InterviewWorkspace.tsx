'use client';

import { usePermission } from '@/hooks/hr/usePermission';
import {
  useInterviewDetail,
  useSaveInterviewNotes,
  useVacancyQuestionBank,
} from '@/hooks/hr/useRecruitmentInterviews';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { Permission } from '@/lib/permissionMap';
import { InterviewSummaryCard } from '@/components/organisms/hr/recruitment/InterviewSummaryCard';
import Link from 'next/link';
import { InterviewCandidateDetails } from '@/components/organisms/hr/recruitment/InterviewCandidateDetails';
import { InterviewMergedNotes } from '@/components/organisms/hr/recruitment/InterviewMergedNotes';
import { InterviewNotesCard } from '@/components/organisms/hr/recruitment/InterviewNotesCard';

/** One interview laid out in three sections: summary, candidate, and the notes taken during it. */
export function InterviewWorkspace({
  candidateId,
  interviewId,
  tenantSlug,
  readOnly = false,
}: {
  candidateId: string;
  interviewId: string;
  tenantSlug: string;
  /** Past interviews are opened from History without editing. */
  readOnly?: boolean;
}) {
  const canSchedule = usePermission(Permission.SCHEDULE_RECRUITMENT_INTERVIEW);
  const { data, isLoading, isInterviewer } = useInterviewDetail(candidateId, interviewId);
  const { saveDraft, submit } = useSaveInterviewNotes(candidateId, interviewId);
  const toast = useToast();
  const questionBank = useVacancyQuestionBank(data?.interview.vacancyId ?? '');

  if (isLoading) return <p className="text-sm text-gray-500">Loading interview…</p>;
  if (!data) return <p className="text-sm text-gray-500">Interview not found.</p>;
  const { interview, candidate, mine, match, screening } = data;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_480px_minmax(0,1fr)] items-start">
      <InterviewSummaryCard interview={interview} />
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-900">Candidate Details</h2>
          <Link
            href={`/${tenantSlug}/hr/recruitment/candidates/${candidate.id}`}
            className="text-sm font-medium text-brand hover:underline"
          >
            View full profile
          </Link>
        </div>
        <InterviewCandidateDetails
          candidate={candidate}
          match={match}
          screening={screening}
          interviewScores={data.interviewScores}
          interviewsOverall={data.interviewsOverall}
        />
      </section>
      {/* Stays in view while the other two sections scroll; scrolls itself if taller than the screen. */}
      <div className="xl:sticky xl:top-0 xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto">
        {interview.status === 'COMPLETED' ? (
          <InterviewMergedNotes submissions={data.submissions} finalRating={data.finalRating} />
        ) : (
          <>
            {!isInterviewer && !readOnly && (
              <p className="mb-3 rounded-input bg-gray-50 px-3 py-2 text-xs text-gray-600">
                You are not an interviewer on this interview, so you cannot write notes.
              </p>
            )}
            <InterviewNotesCard
              key={interviewId}
              initial={mine}
              questionOptions={questionBank}
              canEdit={
                !readOnly &&
                canSchedule === true &&
                isInterviewer &&
                interview.status !== 'CANCELLED'
              }
              submittedCount={data.submittedCount}
              totalInterviewers={data.totalInterviewers}
              isSaving={saveDraft.isPending || submit.isPending}
              onSaveDraft={(n) =>
                saveDraft.mutate(n, {
                  onSuccess: () => toast.success('Draft saved'),
                  onError: (err) => toast.error(extractError(err, 'Could not save the draft')),
                })
              }
              onSubmit={(n) =>
                submit.mutate(n, {
                  onSuccess: ({ interviewCompleted }) =>
                    toast.success(
                      interviewCompleted
                        ? 'Notes submitted. The interview is complete and moved to History.'
                        : 'Notes submitted.',
                    ),
                  onError: (err) => toast.error(extractError(err, 'Could not submit your notes')),
                })
              }
            />
          </>
        )}
      </div>
    </div>
  );
}
