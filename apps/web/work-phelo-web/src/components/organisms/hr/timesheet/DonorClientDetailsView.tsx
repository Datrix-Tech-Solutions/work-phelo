'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { CollapsibleOverview } from '@/components/atoms/CollapsibleOverview';
import { DetailField } from '@/components/atoms/DetailField';
import { TypeChip } from '@/components/atoms/TypeChip';
import { TimesheetBreadcrumb } from '@/components/molecules/hr/timesheet/TimesheetBreadcrumb';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { ClientProjectsList } from '@/components/organisms/hr/timesheet/ClientProjectsList';
import { InvoiceList } from '@/components/organisms/hr/timesheet/InvoiceList';
import { DonorClientModal } from '@/components/organisms/hr/timesheet/DonorClientModal';
import { InvoicePanel } from '@/components/organisms/hr/timesheet/InvoicePanel';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useInBrowser } from '@/hooks/hr/useInBrowser';
import { useProjectClients } from '@/hooks/hr/useProjectClients';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { usePermission } from '@/hooks/hr/usePermission';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeTotals } from '@/hooks/hr/useTimeEntries';
import { useTimeInvoices } from '@/hooks/hr/useTimeInvoices';
import { Permission } from '@/lib/permissionMap';
import { pageBreadcrumb, pageContent } from '@/lib/layout';
import { programmeInvoiceLines } from '@/lib/programmeInvoice';
import { summariseProgramme } from '@/lib/programmeSummary';

type ClientTab = 'projects' | 'invoices';

const TABS: { key: ClientTab; label: string }[] = [
  { key: 'projects', label: 'Projects' },
  { key: 'invoices', label: 'Invoices' },
];

interface Props {
  id: string;
  listHref: string;
}

export function DonorClientDetailsView({ id, listHref }: Props) {
  const router = useRouter();
  // Who is signed in is only known in the browser, which decides what is offered here.
  const inBrowser = useInBrowser();
  const [tab, setTab] = useState<ClientTab>('projects');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const { save, saving } = useSaveAction();
  const canCreate = usePermission(Permission.CREATE_TIME_PROGRAMME);
  const canUpdate = usePermission(Permission.UPDATE_TIME_PROGRAMME);
  const canManage = canCreate || canUpdate;
  const { data: clients = [], isLoading } = useProjectClients();
  const { donorDetails, programmes, updateDonorDetails } = useTimeSheetRecords();
  const { totals } = useTimeTotals();
  const invoices = useTimeInvoices();
  const canInvoice = usePermission(Permission.CREATE_TIME_INVOICE);
  const { data: employees = [] } = useEmployeeOptions();

  if (!inBrowser) return null;

  const root = { label: 'Donors & Clients', href: listHref };
  const client = clients.find((c) => c.id === id);
  if (!client) {
    return (
      <div className={`${pageBreadcrumb} shrink-0`}>
        <TimesheetBreadcrumb trail={[root]} current={isLoading ? 'Loading…' : 'Not found'} />
      </div>
    );
  }

  const details = donorDetails[id];
  const names = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));
  const nameOf = (employeeId: string) => names.get(employeeId) ?? 'Unknown employee';
  const projects = programmes
    .filter((p) => p.donor?.id === id)
    .map((programme) => ({
      programme,
      summary: summariseProgramme(
        programme,
        totals.filter((t) => t.programmeId === programme.id),
        nameOf,
      ),
    }));
  // A new invoice starts with the projects that have something to bill.
  const defaultLines = projects
    .flatMap((p) => programmeInvoiceLines(p.programme, p.summary))
    .filter((line) => line.amount > 0);

  const toggleArchived = () =>
    save(
      () => updateDonorDetails(id, { archived: !details?.archived }),
      'Failed to update the donor or client',
      details?.archived ? 'Donor or client restored' : 'Donor or client archived',
    );

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className={`${pageBreadcrumb} shrink-0`}>
        <TimesheetBreadcrumb trail={[root]} current={client.name} />
      </div>

      <div className={`${pageContent} flex-1 min-h-0 overflow-y-auto flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-lg font-bold text-gray-900 truncate">{client.name}</h1>
              {details?.archived && <TypeChip label="Archived" />}
            </div>
            {details?.businessType && (
              <p className="text-xs text-gray-500 truncate">{details.businessType}</p>
            )}
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                size="xs"
                variant={details?.archived ? 'outline' : 'danger'}
                disabled={saving}
                onClick={toggleArchived}
              >
                {details?.archived ? 'Restore' : 'Archive'}
              </Button>
            </div>
          )}
        </div>

        <CollapsibleOverview>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
            <DetailField label="Business Type" value={details?.businessType || '—'} />
            <DetailField label="Country" value={details?.country || '—'} />
            <DetailField label="Address" value={details?.address || '—'} />
            <DetailField label="Contact Person" value={details?.contactPerson || '—'} />
            <DetailField label="Phone Number" value={details?.phone || '—'} />
          </div>
        </CollapsibleOverview>

        <TabBar tabs={TABS} activeTab={tab} onTabChange={(key) => setTab(key as ClientTab)} />

        {tab === 'projects' && (
          <ClientProjectsList
            projects={projects}
            nameOf={nameOf}
            onOpen={(programmeId) => router.push(`${listHref}/${id}/projects/${programmeId}`)}
          />
        )}
        {tab === 'invoices' && (
          <>
            {canInvoice && (
              <Button size="sm" className="gap-1.5 self-end" onClick={() => setAdding(true)}>
                <Plus className="w-4 h-4" />
                Add Invoice
              </Button>
            )}
            <InvoiceList invoices={invoices.filter((i) => i.client.id === id)} />
          </>
        )}
      </div>

      <DonorClientModal isOpen={editing} client={client} onClose={() => setEditing(false)} />
      <InvoicePanel
        isOpen={adding}
        onClose={() => setAdding(false)}
        client={client}
        defaultLines={defaultLines}
      />
    </div>
  );
}
