'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CollapsibleOverview } from '@/components/atoms/CollapsibleOverview';
import { AvatarStack, AvatarStackPerson } from '@/components/atoms/AvatarStack';
import { DetailField } from '@/components/atoms/DetailField';
import { ProgressBar } from '@/components/atoms/ProgressBar';
import { formatDate } from '@/lib/formatters';
import { Programme } from '@/types/timesheet';

const date = (value: string) => (value ? formatDate(`${value}T00:00:00`) : '—');

interface Props {
  programme: Programme;
  managerName: string;
  /** The project manager and members, shown as avatars. */
  members: AvatarStackPerson[];
  /** Percent of the estimated hours logged. */
  timeUsed: number;
}

/** What the project is, above the tabs so it stays in view on each of them. */
export function ProgrammeOverview({ programme, managerName, members, timeUsed }: Props) {
  const { tenantSlug } = useParams<{ tenantSlug: string }>();
  const { donor } = programme;

  return (
    <CollapsibleOverview>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
          <DetailField label="Project Manager" value={managerName} />
          <DetailField
            label="Donor / Client"
            value={
              // Only project management's clients have a page here.
              donor?.source === 'PROJECT' ? (
                <Link
                  href={`/${tenantSlug}/hr/timesheet/donors-clients/${donor.id}`}
                  className="text-brand hover:underline"
                >
                  {donor.name}
                </Link>
              ) : (
                (donor?.name ?? '—')
              )
            }
          />
          <DetailField label="Start Date" value={date(programme.startDate)} />
          <DetailField label="End Date" value={date(programme.endDate)} />
        </div>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          {programme.estimatedHours > 0 && (
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="text-xs font-medium text-gray-400 uppercase tracking-wide">
                Estimated time used: {timeUsed}%
              </span>
              <ProgressBar
                value={timeUsed}
                showLabel={false}
                fillClassName={timeUsed > 100 ? 'bg-red-500' : 'bg-brand'}
              />
            </div>
          )}
          <div className="ml-auto flex flex-col gap-1">
            <span className="text-xs font-medium text-gray-400 uppercase tracking-wide">
              Members
            </span>
            {members.length > 0 ? (
              <AvatarStack people={members} size={32} max={5} />
            ) : (
              <span className="text-sm text-gray-400">—</span>
            )}
          </div>
        </div>
      </div>
    </CollapsibleOverview>
  );
}
