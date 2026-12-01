import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useBillingOptions, useClient, useRaiseClientBilling } from '@/hooks/marketing/useClients';
import { useAuthStore } from '@/store/auth.store';
import type { PickedProjectClient } from '@/components/molecules/hr/projects/ProjectClientSelect';
import type { BillingOptions } from '@/types/marketing';
import type { ProjectInvoiceBillingOptions } from '@/types/hr';
import type { Invoice, InvoiceInput } from '@/types/timesheet';

const BASE = '/hr/timesheet/invoices';
const NO_INVOICES: Invoice[] = [];

/** The saved invoices you may see, oldest first. */
export function useTimeInvoices() {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const query = useQuery({
    enabled: !!tenantId,
    queryKey: ['timesheet', tenantId, 'invoices'],
    queryFn: async () => (await api.get<Invoice[]>(BASE)).data,
  });
  return query.data ?? NO_INVOICES;
}

/** An invoice to send: its details, and how Accounting is to take it. */
export interface TimeInvoiceSubmission extends Omit<InvoiceInput, 'client' | 'currency'> {
  submissionId: string;
  entityTypeId: string;
  transactionTypeId: string;
  amount: number;
  description?: string;
}

/**
 * Sending a client's invoice to Accounting, the way project management does: a marketing client's goes
 * through marketing, a project management client's straight from HR.
 */
export function useTimeInvoiceBilling(client: PickedProjectClient | undefined, enabled: boolean) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const marketing = client?.source === 'MARKETING';
  const projectClientId = enabled && client?.source === 'PROJECT' ? client.id : '';

  const marketingOptions = useBillingOptions(enabled && marketing);
  const marketingClient = useClient(enabled && marketing ? client.id : '');
  const raiseMarketing = useRaiseClientBilling(marketing ? client.id : '');
  const projectOptions = useQuery({
    enabled: !!projectClientId,
    queryKey: ['timesheet', tenantId, 'invoice-options', projectClientId],
    queryFn: async () => {
      const res = await api.get<ProjectInvoiceBillingOptions>(`${BASE}/options`, {
        params: { clientId: projectClientId },
      });
      return res.data;
    },
    staleTime: 30_000,
    retry: false,
  });

  const own = projectOptions.data;
  const options: BillingOptions | null = marketing
    ? (marketingOptions.data ?? null)
    : own
      ? // The shared billing form is written for marketing's options; this is the same shape.
        {
          canBill: true,
          ready: own.ready,
          reason: null,
          message: own.message ?? null,
          baseCurrency: own.baseCurrency ?? null,
          entityTypes: own.entityTypes,
          transactionTypes: own.transactionTypes,
        }
      : null;
  const lockedEntityTypeId =
    (marketing ? marketingClient.data?.accountingEntityTypeId : own?.entityTypeId) ?? null;

  const active = marketing ? marketingOptions : projectOptions;
  const blockedReason = !client
    ? 'Select the client'
    : active.isLoading
      ? 'Checking Accounting…'
      : active.isError || !options
        ? 'Accounting is currently unavailable'
        : !options.canBill
          ? "You don't have permission to bill clients"
          : !options.ready
            ? (options.message ?? 'Billing is not set up in Accounting yet')
            : null;

  const send = useMutation({
    mutationFn: async (invoice: TimeInvoiceSubmission) => {
      if (!client) return;
      const { submissionId, number, issueDate, dueDate, lines, ...billing } = invoice;
      const { entityTypeId, transactionTypeId, amount, description } = billing;
      const details = {
        submissionId,
        number,
        clientId: client.id,
        issueDate,
        dueDate,
        lines: lines.map((l) => ({ programmeId: l.programmeId, amount: l.amount })),
      };
      const chosenType = lockedEntityTypeId ? {} : { entityTypeId };

      if (!marketing) {
        await api.post(BASE, {
          ...details,
          ...chosenType,
          transactionTypeId,
          description,
        });
        return;
      }
      // The number is held first, so Accounting never gets an invoice that can't be saved.
      await api.post(`${BASE}/reserve`, {
        ...details,
        currency: options?.baseCurrency ?? 'GHS',
      });
      let transactionId: string;
      try {
        const result = await raiseMarketing.mutateAsync({
          submissionId,
          ...chosenType,
          transactionTypeId,
          amount,
          description: description || number,
        });
        transactionId = result.accountingTransactionId;
      } catch (error) {
        await api.delete(`${BASE}/${submissionId}`);
        throw error;
      }
      await api.patch(`${BASE}/${submissionId}/sent`, { transactionId });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['timesheet', tenantId, 'invoices'] });
      // The client has an entity after its first invoice, which fixes the entity type.
      queryClient.invalidateQueries({ queryKey: ['timesheet', tenantId, 'invoice-options'] });
    },
  });

  return { options, lockedEntityTypeId, blockedReason, send };
}
