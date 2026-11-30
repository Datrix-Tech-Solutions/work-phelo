'use client';

import { use } from 'react';
import { ProgrammeDetails } from '@/components/organisms/hr/timesheet/ProgrammeDetails';

export default function TimesheetProgrammePage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = use(params);

  return <ProgrammeDetails id={id} listHref={`/${tenantSlug}/hr/timesheet/programmes-projects`} />;
}
