import { pageHeader } from '@/lib/layout';

export default function TimesheetReportsPage() {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-bold text-gray-900">Reports</h1>
      </div>
    </div>
  );
}
