'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { InvoiceList } from '@/components/organisms/hr/timesheet/InvoiceList';
import { InvoicePanel } from '@/components/organisms/hr/timesheet/InvoicePanel';
import { usePermission } from '@/hooks/hr/usePermission';
import { useTimeInvoices } from '@/hooks/hr/useTimeInvoices';
import { Permission } from '@/lib/permissionMap';
import { programmeInvoiceLines } from '@/lib/programmeInvoice';
import { ProgrammeSummary } from '@/lib/programmeSummary';
import { Programme } from '@/types/timesheet';

interface Props {
  programme: Programme;
  summary: ProgrammeSummary;
}

export function ProgrammeInvoiceTab({ programme, summary }: Props) {
  const invoices = useTimeInvoices();
  const canInvoice = usePermission(Permission.CREATE_TIME_INVOICE);
  const [adding, setAdding] = useState(false);
  const own = invoices.filter((i) => i.lines.some((l) => l.programmeId === programme.id));

  return (
    <>
      {canInvoice && (
        <Button size="sm" className="gap-1.5 self-end" onClick={() => setAdding(true)}>
          <Plus className="w-4 h-4" />
          Add Invoice
        </Button>
      )}

      <InvoiceList invoices={own} />

      <InvoicePanel
        isOpen={adding}
        onClose={() => setAdding(false)}
        client={programme.donor}
        defaultLines={programmeInvoiceLines(programme, summary)}
        lockProjects
      />
    </>
  );
}
