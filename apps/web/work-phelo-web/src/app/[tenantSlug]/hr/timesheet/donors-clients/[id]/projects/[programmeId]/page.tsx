'use client';

import { use } from 'react';
import { ProgrammeDetails } from '@/components/organisms/hr/timesheet/ProgrammeDetails';

/** A project opened from its donor or client, so the breadcrumb goes back that way. */
export default function TimesheetClientProjectPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string; programmeId: string }>;
}) {
  const { tenantSlug, id, programmeId } = use(params);
  const listHref = `/${tenantSlug}/hr/timesheet/donors-clients`;

  return (
    <ProgrammeDetails
      id={programmeId}
      listHref={listHref}
      listLabel="Donors & Clients"
      clientHref={`${listHref}/${id}`}
    />
  );
}
