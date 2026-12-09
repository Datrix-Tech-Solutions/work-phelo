'use client';

import { Star } from 'lucide-react';
import { Badge, BadgeProps } from '@/components/atoms/Badge';
import { Avatar } from '@/components/atoms/Avatar';
import { cardClass, cn } from '@/lib/utils';
import type { InterviewerNotes, InterviewRecommendation } from '@/types/recruitment';

const RECOMMENDATION_LABEL: Record<InterviewRecommendation, string> = {
  PROCEED: 'Proceed',
  HOLD: 'Hold',
  REJECT: 'Reject',
};
const RECOMMENDATION_VARIANT: Record<InterviewRecommendation, BadgeProps['variant']> = {
  PROCEED: 'success',
  HOLD: 'warning',
  REJECT: 'danger',
};

function Stars({ rating }: { rating: number | null }) {
  if (rating === null) return <span className="text-sm text-gray-400">Not rated</span>;
  return (
    <span className="flex items-center gap-0.5" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={16}
          className={n <= rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}
        />
      ))}
    </span>
  );
}

/** The completed interview's notes from every interviewer, with the final rating on top. */
export function InterviewMergedNotes({
  submissions,
  finalRating,
}: {
  submissions: InterviewerNotes[];
  finalRating: number | null;
}) {
  const counts = (Object.keys(RECOMMENDATION_LABEL) as InterviewRecommendation[])
    .map((r) => ({ r, n: submissions.filter((s) => s.recommendation === r).length }))
    .filter((c) => c.n > 0);

  return (
    <section className={cardClass('p-5 flex flex-col gap-4')}>
      <h2 className="text-base font-bold text-gray-900">Interview Notes</h2>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-input bg-gray-50 px-4 py-3">
        <div>
          <p className="text-xs font-semibold text-gray-500">Final rating</p>
          <p className="text-xl font-bold text-gray-900">
            {finalRating !== null ? finalRating.toFixed(1) : '—'}
            <span className="text-sm font-medium text-gray-400"> / 5</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {counts.map(({ r, n }) => (
            <span key={r} className="inline-flex items-center gap-1.5 text-xs text-gray-600">
              <Badge label={RECOMMENDATION_LABEL[r]} variant={RECOMMENDATION_VARIANT[r]} />× {n}
            </span>
          ))}
        </div>
      </div>

      <div className="divide-y divide-gray-100">
        {submissions.map((s) => (
          <div key={s.interviewer} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Avatar name={s.interviewer} size="sm" />
                <span className="truncate text-sm font-semibold text-gray-900">
                  {s.interviewer}
                </span>
              </div>
              {s.recommendation && (
                <Badge
                  label={RECOMMENDATION_LABEL[s.recommendation]}
                  variant={RECOMMENDATION_VARIANT[s.recommendation]}
                />
              )}
            </div>
            <Stars rating={s.rating} />

            {s.questions.length > 0 && (
              <ul className="flex flex-col gap-2">
                {s.questions.map((q, i) => (
                  <li key={q.id} className="flex gap-2">
                    <span className="w-4 shrink-0 pt-px text-xs font-semibold text-gray-400">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">{q.question || '—'}</p>
                      <p className={cn('whitespace-pre-line text-sm text-gray-600')}>
                        {q.answer || '—'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {s.notes && <p className="whitespace-pre-line text-sm text-gray-700">{s.notes}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
