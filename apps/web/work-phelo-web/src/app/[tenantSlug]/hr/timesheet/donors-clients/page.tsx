import { DonorsClientsTable } from '@/components/organisms/hr/timesheet/DonorsClientsTable';
import { pageContent, pageHeader } from '@/lib/layout';

export default function TimesheetDonorsClientsPage() {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-bold text-gray-900">Donors &amp; Clients</h1>
      </div>
      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col`}>
        <DonorsClientsTable />
      </div>
    </div>
  );
}
