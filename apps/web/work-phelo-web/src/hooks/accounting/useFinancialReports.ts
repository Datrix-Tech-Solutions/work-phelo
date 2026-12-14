import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  AccountActivityReport,
  BalanceSheetReport,
  CashFlowStatementReport,
  GeneralLedgerReport,
  IncomeStatementReport,
  TrialBalanceReport,
} from '@/types/accounting';

type Params = Record<string, string | boolean | undefined>;

function useReportQuery<T>(name: string, params: Params, enabled = true, keepPrevious = false) {
  return useQuery({
    queryKey: ['accounting', 'reports', name, params],
    queryFn: async () => (await api.get<T>(`/accounting/reports/${name}`, { params })).data,
    enabled,
    // For paged reports: the current page stays up while the next one loads.
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  });
}

export function useGeneralLedgerReport(params: Params, enabled: boolean) {
  return useReportQuery<GeneralLedgerReport>('general-ledger', params, enabled);
}

export function useAccountActivityReport(params: Params, enabled: boolean) {
  return useReportQuery<AccountActivityReport>('account-activity', params, enabled, true);
}

export function useTrialBalanceReport(params: Params, enabled: boolean) {
  return useReportQuery<TrialBalanceReport>('trial-balance', params, enabled);
}

export function useIncomeStatementReport(params: Params, enabled: boolean) {
  return useReportQuery<IncomeStatementReport>('income-statement', params, enabled);
}

export function useBalanceSheetReport(params: Params, enabled: boolean) {
  return useReportQuery<BalanceSheetReport>('balance-sheet', params, enabled);
}

export function useCashFlowStatementReport(params: Params, enabled: boolean) {
  return useReportQuery<CashFlowStatementReport>('cash-flow-statement', params, enabled);
}
