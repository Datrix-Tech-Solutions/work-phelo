import { ProgressBar } from '@/components/atoms/ProgressBar';
import { DashboardCard } from '@/components/molecules/hr/timesheet/DashboardCard';
import { invoiceTotal } from '@/lib/programmeInvoice';
import { billingTotals } from '@/lib/timesheetDashboard';
import { formatMoney } from '@/lib/timesheetTime';
import { Invoice } from '@/types/timesheet';

const RECENT_INVOICES = 4;

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="truncate text-sm text-gray-600">{label}</span>
      <span className="shrink-0 text-sm font-semibold text-gray-900">{value}</span>
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <h4 className="mt-3 border-t border-gray-100 pt-2 text-[10px] font-medium uppercase tracking-wide text-gray-400">
      {children}
    </h4>
  );
}

interface Props {
  billing: ReturnType<typeof billingTotals>;
  /** Oldest first, as saved. */
  invoices: Invoice[];
}

export function BillingSummaryCard({ billing, invoices }: Props) {
  const recent = invoices.slice(-RECENT_INVOICES).reverse();
  // Of what has been invoiced and what is still waiting.
  const billed = billing.invoiced + billing.uninvoiced;
  const invoicedShare = billed > 0 ? Math.round((billing.invoiced / billed) * 100) : 0;

  return (
    <DashboardCard title="Billing" subtitle="">
      <Line label="Billable" value={formatMoney(billing.billable)} />
      <Line label="Invoiced" value={formatMoney(billing.invoiced)} />
      <Line label="Uninvoiced" value={formatMoney(billing.uninvoiced)} />
      {billed > 0 && (
        <div className="flex flex-col gap-1 py-1">
          <ProgressBar value={invoicedShare} showLabel={false} />
          <span className="text-xs text-gray-500">{invoicedShare}% invoiced</span>
        </div>
      )}

      <Heading>Uninvoiced by donor / client</Heading>
      {billing.uninvoicedByClient.length > 0 ? (
        billing.uninvoicedByClient.map((c) => (
          <Line key={c.id} label={c.name} value={formatMoney(c.amount)} />
        ))
      ) : (
        <p className="py-1 text-sm text-gray-400">Nothing waiting to be invoiced.</p>
      )}

      <Heading>Recent invoices</Heading>
      {recent.length > 0 ? (
        recent.map((i) => (
          <Line
            key={i.id}
            label={`${i.number} · ${i.client.name}`}
            value={formatMoney(invoiceTotal(i.lines), i.currency)}
          />
        ))
      ) : (
        <p className="py-1 text-sm text-gray-400">No invoices yet.</p>
      )}
    </DashboardCard>
  );
}
