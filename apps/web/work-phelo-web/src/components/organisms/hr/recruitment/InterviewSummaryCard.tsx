'use client';

import { Badge, BadgeProps } from '@/components/atoms/Badge';
import { DetailField } from '@/components/atoms/DetailField';
import { cardClass } from '@/lib/utils';
import { formatDate, formatTime } from '@/lib/formatters';
import type { InterviewListItem, InterviewMode, InterviewStatus } from '@/types/recruitment';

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

/** Section 1: what the interview is, when and how it happens. */
export function InterviewSummaryCard({ interview }: { interview: InterviewListItem }) {
  return (
    <section className={cardClass('p-5 flex flex-col gap-4')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-gray-900">Interview Summary</h2>
        <Badge label={STATUS_LABEL[interview.status]} variant={STATUS_VARIANT[interview.status]} />
      </div>
      <DetailField label="Interview" value={interview.title} />
      <DetailField label="Job opening" value={interview.vacancyTitle} />
      <DetailField
        label="Date & time"
        value={`${formatDate(interview.scheduledAt)}, ${formatTime(interview.scheduledAt)}`}
      />
      <DetailField label="Duration" value={`${interview.durationMinutes} minutes`} />
      <DetailField label="Mode" value={MODE_LABELS[interview.mode]} />
      {interview.mode === 'IN_PERSON' && (
        <DetailField label="Location" value={interview.location ?? '—'} />
      )}
      {interview.mode === 'VIDEO' && (
        <>
          <DetailField label="Platform" value={interview.platform ?? '—'} />
          <DetailField label="Meeting link" value={interview.meetingLink ?? '—'} />
        </>
      )}
      {interview.mode === 'PHONE' && <DetailField label="Phone" value={interview.phone ?? '—'} />}
      <DetailField label="Interviewers" value={interview.interviewers.join(', ') || '—'} />
      {interview.notes && <DetailField label="Instructions" value={interview.notes} />}
    </section>
  );
}
