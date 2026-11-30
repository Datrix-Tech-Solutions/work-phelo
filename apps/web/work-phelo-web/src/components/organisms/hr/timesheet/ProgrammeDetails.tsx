'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { TypeChip } from '@/components/atoms/TypeChip';
import { TimesheetBreadcrumb } from '@/components/molecules/hr/timesheet/TimesheetBreadcrumb';
import { useInBrowser } from '@/hooks/hr/useInBrowser';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { ProgrammeActivitiesTab } from '@/components/organisms/hr/timesheet/ProgrammeActivitiesTab';
import { ProgrammeBillingTab } from '@/components/organisms/hr/timesheet/ProgrammeBillingTab';
import { ProgrammeOverview } from '@/components/organisms/hr/timesheet/ProgrammeOverview';
import { ProgrammeInvoiceTab } from '@/components/organisms/hr/timesheet/ProgrammeInvoiceTab';
import { ProgrammeOverviewTab } from '@/components/organisms/hr/timesheet/ProgrammeOverviewTab';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { useToast } from '@/hooks/useToast';
import { ProgrammePanel } from '@/components/organisms/hr/timesheet/ProgrammePanel';
import { pageBreadcrumb, pageContent } from '@/lib/layout';
import { summariseProgramme } from '@/lib/programmeSummary';

type DetailsTab = 'overview' | 'activities' | 'billing' | 'invoice';

const TABS: { key: DetailsTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'activities', label: 'Activities' },
  { key: 'billing', label: 'Billing' },
  { key: 'invoice', label: 'Invoice' },
];

interface Props {
  id: string;
  listHref: string;
  listLabel?: string;
  /** Set when opened from a donor or client's page, which then joins the breadcrumb. */
  clientHref?: string;
}

export function ProgrammeDetails({
  id,
  listHref,
  listLabel = 'Programmes & Projects',
  clientHref,
}: Props) {
  // The records are in this browser, so the server has nothing to render them from.
  const inBrowser = useInBrowser();
  const [tab, setTab] = useState<DetailsTab>('overview');
  // Kept after the panel closes, so it doesn't change while sliding away.
  const [panelMode, setPanelMode] = useState<'edit' | 'duplicate'>('edit');
  const [panelOpen, setPanelOpen] = useState(false);
  const toast = useToast();
  const { programmes, entries, updateProgramme } = useTimesheetData();
  const { data: employees = [] } = useEmployeeOptions();

  if (!inBrowser) return null;

  const programme = programmes.find((p) => p.id === id);
  const trail = [
    { label: listLabel, href: listHref },
    ...(clientHref
      ? [{ label: programme?.donor?.name ?? 'Donor / Client', href: clientHref }]
      : []),
  ];
  if (!programme) {
    return (
      <div className={`${pageBreadcrumb} shrink-0`}>
        <TimesheetBreadcrumb trail={trail} current="Project not found" />
      </div>
    );
  }

  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const nameOf = (employeeId: string) => names.get(employeeId) ?? 'Unknown employee';

  const logged = entries
    .filter((e) => e.programmeId === id)
    // Newest first.
    .sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`));
  const summary = summariseProgramme(programme, logged, nameOf);

  const openPanel = (mode: 'edit' | 'duplicate') => {
    setPanelMode(mode);
    setPanelOpen(true);
  };

  const toggleArchived = () => {
    updateProgramme(programme.id, { archived: !programme.archived });
    toast.success(programme.archived ? 'Project restored' : 'Project archived');
  };

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageBreadcrumb} shrink-0`}>
        <TimesheetBreadcrumb trail={trail} current={programme.name} />
      </div>

      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-lg font-bold text-gray-900 truncate">{programme.name}</h1>
              {programme.archived && <TypeChip label="Archived" />}
            </div>
            {programme.donor && (
              <p className="text-xs text-gray-500 truncate">{programme.donor.name}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="xs" variant="outline" onClick={() => openPanel('edit')}>
              Edit
            </Button>
            <Button size="xs" variant="success" onClick={() => openPanel('duplicate')}>
              Duplicate
            </Button>
            <Button
              size="xs"
              variant={programme.archived ? 'outline' : 'danger'}
              onClick={toggleArchived}
            >
              {programme.archived ? 'Restore' : 'Archive'}
            </Button>
          </div>
        </div>

        <ProgrammeOverview
          programme={programme}
          managerName={programme.managerId ? nameOf(programme.managerId) : '—'}
          // Those on the team, not people who only logged time before leaving it.
          members={summary.members
            .filter((m) => m.role !== 'Not on the team')
            .map(({ id, name }) => ({ id, name }))}
          timeUsed={summary.timeUsed}
        />

        <TabBar tabs={TABS} activeTab={tab} onTabChange={(key) => setTab(key as DetailsTab)} />

        {tab === 'overview' && <ProgrammeOverviewTab programme={programme} summary={summary} />}
        {tab === 'activities' && (
          <ProgrammeActivitiesTab programme={programme} entries={logged} nameOf={nameOf} />
        )}
        {tab === 'billing' && <ProgrammeBillingTab programme={programme} summary={summary} />}
        {tab === 'invoice' && <ProgrammeInvoiceTab programme={programme} summary={summary} />}
      </div>

      <ProgrammePanel
        isOpen={panelOpen}
        source={{ mode: panelMode, programme }}
        onClose={() => setPanelOpen(false)}
      />
    </div>
  );
}
