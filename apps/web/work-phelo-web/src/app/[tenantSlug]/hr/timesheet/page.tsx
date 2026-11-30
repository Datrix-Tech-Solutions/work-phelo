import { redirect } from 'next/navigation';

/** Time Sheet opens on its dashboard. */
export default async function TimesheetPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  redirect(`/${tenantSlug}/hr/timesheet/dashboard`);
}
