'use client';

import { use } from 'react';
import { DonorClientDetailsView } from '@/components/organisms/hr/timesheet/DonorClientDetailsView';

export default function TimesheetDonorClientPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = use(params);

  return <DonorClientDetailsView id={id} listHref={`/${tenantSlug}/hr/timesheet/donors-clients`} />;
}
