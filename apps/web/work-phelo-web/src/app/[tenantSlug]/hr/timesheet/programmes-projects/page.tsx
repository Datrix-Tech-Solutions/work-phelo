import { ProgrammesProjectsTable } from '@/components/organisms/hr/timesheet/ProgrammesProjectsTable';
import { pageContent, pageHeader } from '@/lib/layout';

export default function TimesheetProgrammesProjectsPage() {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageHeader} shrink-0`}>
        <h1 className="text-xl font-bold text-gray-900">Programmes &amp; Projects</h1>
      </div>
      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col`}>
        <ProgrammesProjectsTable />
      </div>
    </div>
  );
}
