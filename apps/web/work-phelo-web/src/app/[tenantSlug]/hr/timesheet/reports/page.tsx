import { ReportsContent } from '@/components/organisms/hr/timesheet/ReportsContent';
import { pageContent, pageHeader } from '@/lib/layout';

export default function TimesheetReportsPage() {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-bold text-gray-900">Reports</h1>
      </div>
      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col`}>
        <ReportsContent />
      </div>
    </div>
  );
}
