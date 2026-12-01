import { ReceiptText } from 'lucide-react';
import {
  ActivityCell,
  ActivityList,
  ActivityRow,
} from '@/components/molecules/hr/timesheet/ActivityList';
import { invoiceTotal } from '@/lib/programmeInvoice';
import { formatMoney } from '@/lib/timesheetTime';
import { Invoice } from '@/types/timesheet';

const formatDate = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** What Accounting last said, e.g. "Draft". It reports a marketing client's invoices to marketing. */
const status = (state: string | null) =>
  state ? `${state.charAt(0)}${state.slice(1).toLowerCase()}` : 'Sent';

/** Saved invoices, newest first. */
export function InvoiceList({ invoices }: { invoices: Invoice[] }) {
  return (
    <ActivityList
      title="Invoices"
      count={invoices.length}
      noun={['invoice', 'invoices']}
      emptyMessage="No invoices yet"
    >
      {[...invoices].reverse().map((invoice) => (
        <ActivityRow
          key={invoice.id}
          icon={<ReceiptText className="w-4 h-4" />}
          name={invoice.number}
          detail={invoice.client.name}
          gridClassName="grid-cols-[minmax(0,1fr)_120px_120px_100px_160px]"
        >
          <ActivityCell label="Issue Date" value={formatDate(invoice.issueDate)} />
          <ActivityCell label="Due Date" value={formatDate(invoice.dueDate)} />
          <ActivityCell label="Status" value={status(invoice.state)} />
          <ActivityCell
            label="Amount"
            value={formatMoney(invoiceTotal(invoice.lines), invoice.currency)}
          />
        </ActivityRow>
      ))}
    </ActivityList>
  );
}
