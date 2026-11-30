'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { InvoiceList } from '@/components/organisms/hr/timesheet/InvoiceList';
import { InvoicePanel } from '@/components/organisms/hr/timesheet/InvoicePanel';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { programmeInvoiceLines } from '@/lib/programmeInvoice';
import { ProgrammeSummary } from '@/lib/programmeSummary';
import { Programme } from '@/types/timesheet';

interface Props {
  programme: Programme;
  summary: ProgrammeSummary;
}

export function ProgrammeInvoiceTab({ programme, summary }: Props) {
  const { invoices } = useTimesheetData();
  const [adding, setAdding] = useState(false);
  const own = invoices.filter((i) => i.lines.some((l) => l.programmeId === programme.id));

  return (
    <>
      <Button size="sm" className="gap-1.5 self-end" onClick={() => setAdding(true)}>
        <Plus className="w-4 h-4" />
        Add Invoice
      </Button>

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
