'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { NumberField } from '@/components/atoms/NumberField';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { TableButton } from '@/components/atoms/TableButton';
import {
  clientValue,
  PickedProjectClient,
  ProjectClientSelect,
} from '@/components/molecules/hr/projects/ProjectClientSelect';
import {
  ClientBillingErrors,
  ClientBillingFields,
  ClientBillingValues,
  EMPTY_BILLING,
  resolveEntityTypeId,
  validateBilling,
} from '@/components/molecules/marketing/ClientBillingFields';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { useTimeTotals } from '@/hooks/hr/useTimeEntries';
import { useTimeInvoiceBilling, useTimeInvoices } from '@/hooks/hr/useTimeInvoices';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';
import { DEFAULT_CURRENCY } from '@/lib/payroll-engine/constants';
import { invoiceTotal, nextInvoiceNumber, programmeInvoiceLines } from '@/lib/programmeInvoice';
import { summariseProgramme } from '@/lib/programmeSummary';
import { formatMoney, toDateKey } from '@/lib/timesheetTime';
import { InvoiceLine } from '@/types/timesheet';

type LineDraft = InvoiceLine & { key: number };

interface Form {
  number: string;
  client?: PickedProjectClient;
  issueDate: string;
  dueDate: string;
  lines: LineDraft[];
}

const emptyLine = (key: number): LineDraft => ({ key, name: '', amount: 0 });

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Chosen when the form opens. */
  client?: PickedProjectClient;
  /** What the form opens with. */
  defaultLines: InvoiceLine[];
  /** Raised from one programme: its lines keep their project and no others can be added. */
  lockProjects?: boolean;
}

/** A new invoice for a client. Not tied to one programme, so a client's page can use it too. */
export function InvoicePanel({ isOpen, onClose, client, defaultLines, lockProjects }: Props) {
  const toast = useToast();
  const { programmes, donorDetails } = useTimeSheetRecords();
  const { totals } = useTimeTotals();
  const invoices = useTimeInvoices();
  const archivedClients = Object.keys(donorDetails).filter((id) => donorDetails[id].archived);
  // Null until something is changed, so the form follows what it was opened with.
  const [draft, setDraft] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [billing, setBilling] = useState<ClientBillingValues>(EMPTY_BILLING);
  const [billingErrors, setBillingErrors] = useState<ClientBillingErrors>({});
  // One id per invoice: sending it again never creates a second one.
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());

  const form: Form = draft ?? {
    number: nextInvoiceNumber(invoices),
    client,
    issueDate: toDateKey(new Date()),
    dueDate: '',
    lines: defaultLines.length
      ? defaultLines.map((line, i) => ({ ...line, key: i + 1 }))
      : [emptyLine(1)],
  };

  const { options, lockedEntityTypeId, blockedReason, send } = useTimeInvoiceBilling(
    form.client,
    isOpen,
  );
  const currency = options?.baseCurrency ?? DEFAULT_CURRENCY;
  const total = invoiceTotal(form.lines);

  const change = (changes: Partial<Form>) => {
    setError('');
    setDraft({ ...form, ...changes });
  };

  const changeLine = (key: number, changes: Partial<InvoiceLine>) =>
    change({ lines: form.lines.map((l) => (l.key === key ? { ...l, ...changes } : l)) });

  // Only the chosen client's projects can go on their invoice.
  const projectOptions = programmes
    .filter((p) => !!form.client && p.donor?.id === form.client.id)
    .map((p) => ({ value: p.id, label: p.name }));

  /** A locked line's project is listed even when the client was changed. */
  const optionsFor = (line: LineDraft) => {
    const own = programmes.find((p) => p.id === line.programmeId);
    if (!own || projectOptions.some((o) => o.value === own.id)) return projectOptions;
    return [...projectOptions, { value: own.id, label: own.name }];
  };

  /** A picked project brings its name and what it comes to. */
  const pickProject = (key: number, programmeId: string) => {
    const programme = programmes.find((p) => p.id === programmeId);
    if (!programme) return changeLine(key, { programmeId: undefined, name: '', amount: 0 });
    // Names aren't needed to work out the amount.
    const summary = summariseProgramme(
      programme,
      totals.filter((t) => t.programmeId === programmeId),
      () => '',
    );
    changeLine(key, programmeInvoiceLines(programme, summary)[0]);
  };

  const handleClose = () => {
    setDraft(null);
    setError('');
    setBilling(EMPTY_BILLING);
    setBillingErrors({});
    setSubmissionId(crypto.randomUUID());
    onClose();
  };

  /** What stops the invoice being saved, if anything. */
  const findProblem = (): string => {
    const number = form.number.trim().toLowerCase();
    if (!number) return 'Enter the invoice number';
    if (invoices.some((i) => i.number.toLowerCase() === number)) {
      return 'That invoice number is already used';
    }
    if (!form.client) return 'Select the client';
    if (!form.issueDate || !form.dueDate) return 'Pick the issue date and the due date';
    if (form.dueDate < form.issueDate) return 'The due date is before the issue date';
    if (form.lines.some((l) => !l.programmeId || l.amount <= 0)) {
      return 'Give every line a project and an amount';
    }
    return '';
  };

  /** The billing choices, with the amount the lines come to. */
  const billingValues = { ...billing, amount: total.toFixed(2) };

  const handleSend = () => {
    const problem = findProblem();
    if (problem) return setError(problem);
    if (blockedReason || !options) return setError(blockedReason ?? '');
    const errors = validateBilling(billingValues, options, lockedEntityTypeId);
    setBillingErrors(errors);
    if (Object.keys(errors).length > 0) return;

    send.mutate(
      {
        submissionId,
        number: form.number.trim(),
        issueDate: form.issueDate,
        dueDate: form.dueDate,
        lines: form.lines,
        entityTypeId: resolveEntityTypeId(billingValues, options, lockedEntityTypeId),
        transactionTypeId: billingValues.transactionTypeId,
        amount: total,
        description: billingValues.description.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success('Invoice sent to Accounting');
          handleClose();
        },
        onError: (e) => setError(apiErrorMessage(e, 'Failed to send the invoice')),
      },
    );
  };

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={handleClose}
      title="Add Invoice"
      description="Accounting will receive it as a draft, to review and post."
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={!!blockedReason}
            isLoading={send.isPending}
            loadingText="Sending…"
          >
            Send to Accounting
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ProjectClientSelect
            // A new client has no projects to invoice.
            allowCreate={false}
            hiddenIds={archivedClients}
            label="Client"
            placeholder="Select a client"
            value={form.client ? clientValue(form.client.source, form.client.id) : ''}
            selected={form.client}
            onChange={(_, next) => {
              setBilling(EMPTY_BILLING);
              setBillingErrors({});
              // Another client's projects don't belong on the invoice.
              change({ client: next, ...(lockProjects ? {} : { lines: [emptyLine(1)] }) });
            }}
          />
          <Input
            label="Invoice Number"
            value={form.number}
            onChange={(e) => change({ number: e.target.value })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DatePicker
            label="Issue Date"
            value={form.issueDate}
            onChange={(issueDate) => change({ issueDate })}
          />
          <DatePicker
            label="Due Date"
            value={form.dueDate}
            minDate={form.issueDate || undefined}
            onChange={(dueDate) => change({ dueDate })}
          />
        </div>

        <div className="flex flex-col gap-2 border-t border-gray-200 pt-3">
          <div className="grid grid-cols-[minmax(0,1fr)_9rem_2rem] gap-3">
            <span className="text-sm font-bold text-gray-900">Name</span>
            <span className="text-sm font-bold text-gray-900">Amount</span>
          </div>
          {form.lines.map((line, i) => (
            <div
              key={line.key}
              className="grid grid-cols-[minmax(0,1fr)_9rem_2rem] items-center gap-3"
            >
              <SearchSelect
                placeholder="Select a project"
                options={optionsFor(line)}
                value={line.programmeId ?? ''}
                disabled={lockProjects}
                onChange={(programmeId) => pickProject(line.key, programmeId)}
              />
              <NumberField
                ariaLabel={`Amount of line ${i + 1}`}
                className="w-full py-2"
                value={line.amount}
                onChange={(amount) => changeLine(line.key, { amount })}
              />
              {/* The last line stays, so there is always one to fill in. */}
              {form.lines.length > 1 && (
                <TableButton
                  variant="red"
                  aria-label={`Remove line ${i + 1}`}
                  title="Remove line"
                  onClick={() => change({ lines: form.lines.filter((l) => l.key !== line.key) })}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </TableButton>
              )}
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 self-start"
            disabled={lockProjects}
            onClick={() =>
              change({
                lines: [...form.lines, emptyLine(Math.max(...form.lines.map((l) => l.key)) + 1)],
              })
            }
          >
            <Plus className="w-4 h-4" />
            Add Line
          </Button>
        </div>

        <div className="flex justify-between gap-3 border-t border-gray-200 pt-3">
          <span className="text-sm font-semibold text-gray-600">Total</span>
          <span className="text-sm font-bold text-gray-900">{formatMoney(total, currency)}</span>
        </div>

        {form.client && blockedReason && (
          <p className="text-sm font-medium text-amber-600">{blockedReason}</p>
        )}
        {form.client && !blockedReason && options && (
          <div className="border-t border-gray-200 pt-3">
            <ClientBillingFields
              options={options}
              values={billingValues}
              onChange={setBilling}
              errors={billingErrors}
              lockedEntityTypeId={lockedEntityTypeId}
              lockAmount
            />
          </div>
        )}

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </SidePanel>
  );
}
