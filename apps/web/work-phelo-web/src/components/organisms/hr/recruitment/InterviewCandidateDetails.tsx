'use client';

import { GraduationCap } from 'lucide-react';
import { cardClass, frostedAvatarStyle } from '@/lib/utils';
import {
  AnswerDecision,
  Chips,
  EMPTY,
  ExperienceTimeline,
  ExternalLinkRow,
  SummarySection,
  educationDuration,
  salaryLabel,
} from '@/components/molecules/hr/recruitment/CandidateOverviewTab';
import { MatchScore } from '@/components/molecules/hr/recruitment/CandidateProgressColumn';
import { formatDate } from '@/lib/formatters';
import type { InterviewScores, MatchCriterion, MatchResult } from '@/lib/hr/candidateMatch';
import type { CandidateInterviewScore, RecruitmentCandidateDetail } from '@/types/recruitment';

/**
 * Everything the candidate submitted, as one continuous card: no stage progress, no
 * separate cards. Reuses the candidate profile's own pieces so the two stay alike.
 */
export function InterviewCandidateDetails({
  candidate,
  match,
  screening,
  interviewScores,
  interviewsOverall,
}: {
  candidate: RecruitmentCandidateDetail;
  match: MatchResult | null;
  screening: MatchCriterion | null;
  /** Completed interviews of this candidate, and their average as a percentage. */
  interviewScores: CandidateInterviewScore[];
  interviewsOverall: number | null;
}) {
  const interviews: InterviewScores | null =
    interviewsOverall !== null
      ? {
          overall: interviewsOverall,
          items: interviewScores.map((i) => ({
            id: i.interviewId,
            label: `${i.title}, ${formatDate(i.scheduledAt)}`,
            score: i.percent,
            detail: `${i.rating.toFixed(1)} / 5`,
          })),
        }
      : null;
  const links = [
    candidate.portfolioUrl && { label: 'Portfolio', url: candidate.portfolioUrl },
    candidate.githubUrl && { label: 'GitHub', url: candidate.githubUrl },
  ].filter((l): l is { label: string; url: string } => !!l);
  const salary = salaryLabel(candidate);

  return (
    <div className={cardClass('p-5 divide-y divide-gray-100')}>
      <SummarySection title="Match Summary">
        <MatchScore match={match} screening={screening} interviews={interviews} />
      </SummarySection>

      <SummarySection title="About Candidate">
        {candidate.professionalSummary ? (
          <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
            {candidate.professionalSummary}
          </p>
        ) : (
          EMPTY
        )}
      </SummarySection>

      <SummarySection title="Skills">
        {candidate.skills.length > 0 ? <Chips items={candidate.skills} /> : EMPTY}
      </SummarySection>

      <SummarySection title="Education">
        {candidate.educationHistory.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {candidate.educationHistory.map((e) => {
              const duration = educationDuration(e);
              return (
                <li key={`${e.school}-${e.startYear}`} className="flex items-start gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/30 text-white"
                    style={frostedAvatarStyle('var(--module-btn-bg, var(--color-brand))')}
                  >
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{e.school}</p>
                    {e.level && <p className="text-xs text-gray-500">{e.level}</p>}
                    {duration && <p className="text-xs text-gray-400 mt-0.5">{duration}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          EMPTY
        )}
      </SummarySection>

      <SummarySection title="Experience">
        {candidate.experienceHistory.length > 0 ? (
          <ExperienceTimeline items={candidate.experienceHistory} />
        ) : (
          EMPTY
        )}
      </SummarySection>

      <SummarySection title="Languages">
        {candidate.languages.length > 0 ? <Chips items={candidate.languages} /> : EMPTY}
      </SummarySection>

      {candidate.certificates.length > 0 && (
        <SummarySection title="Certificates">
          <Chips items={candidate.certificates} />
        </SummarySection>
      )}

      <SummarySection title="Links">
        {links.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {links.map((l) => (
              <ExternalLinkRow key={l.label} {...l} />
            ))}
          </div>
        ) : (
          EMPTY
        )}
      </SummarySection>

      {candidate.reference && (
        <SummarySection title="Reference">
          <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
            {candidate.reference}
          </p>
        </SummarySection>
      )}

      <SummarySection title="Expected Salary">
        {salary ? <p className="text-sm font-semibold text-gray-900">{salary}</p> : EMPTY}
      </SummarySection>

      <SummarySection title="Screening Questions">
        {candidate.answers.length > 0 ? (
          <ul className="flex flex-col divide-y divide-gray-100">
            {candidate.answers.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gray-500">{a.question}</p>
                  <p className="mt-1 whitespace-pre-line text-sm text-gray-900">
                    {a.selectedOptions.length > 0 ? a.selectedOptions.join(', ') : a.answer}
                  </p>
                </div>
                <AnswerDecision
                  decision={a.screeningDecision ?? undefined}
                  enabled={false}
                  pending={false}
                  pendingDecision={undefined}
                  onDecide={() => {}}
                />
              </li>
            ))}
          </ul>
        ) : (
          EMPTY
        )}
      </SummarySection>
    </div>
  );
}
