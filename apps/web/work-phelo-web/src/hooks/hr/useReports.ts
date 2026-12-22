import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { datasetModule, mergeCatalogs, reportsPath } from '@/lib/analytics/modules';
import { api } from '@/lib/api';
import { blockKind, filterCaption, runnableBlock } from '@/lib/hr/reportBuilder';
import { useAuthStore } from '@/store/auth.store';
import {
  EMPLOYEE_FILTER,
  ReportBlock,
  ReportCatalog,
  ReportEmployee,
  ReportModule,
  ReportPeriod,
  ReportResult,
  ReportSpec,
  ReportType,
  ReportVisibility,
  SavedReport,
  SavedReportSource,
  SavedReportSummary,
} from '@/types/reports';

const catalogQuery = (module: ReportModule) =>
  queryOptions({
    queryKey: ['reports', 'catalog', module] as const,
    queryFn: async () => {
      const res = await api.get<ReportCatalog>(`${reportsPath(module)}/catalog`);
      return res.data;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

/**
 * Everything that can be reported on, from every module that answers. `first` is the module the
 * user came from, whose data is offered first.
 */
export function useReportCatalog(first: ReportModule = 'hr') {
  const marketingOn = useAuthStore((s) => !!s.user?.featureConfig?.marketing?.['sales-crm']);
  const accountingOn = useAuthStore((s) => !!s.user?.moduleConfig?.accounting);
  const hr = useQuery(catalogQuery('hr'));
  const marketing = useQuery({ ...catalogQuery('marketing'), enabled: marketingOn });
  const accounting = useQuery({ ...catalogQuery('accounting'), enabled: accountingOn });

  const catalogs = [
    { module: 'hr' as const, catalog: hr.data },
    { module: 'marketing' as const, catalog: marketing.data },
    { module: 'accounting' as const, catalog: accounting.data },
  ];
  // The module the user came from goes first; the rest keep their order.
  catalogs.sort((a, b) => Number(b.module === first) - Number(a.module === first));
  // Held back until all have answered, so the list doesn't change under an open form.
  const loading = hr.isLoading || marketing.isLoading || accounting.isLoading;
  return { data: loading ? undefined : mergeCatalogs(catalogs) };
}

/** The query that runs one block, shared by whatever needs its result. */
export const runReportBlockQuery = (
  type: ReportType,
  block: ReportBlock,
  period: ReportPeriod,
  paging?: { page: number; pageSize: number },
) =>
  queryOptions({
    // Only what is asked: where an analysis sits, or what it is called, never asks again.
    queryKey: ['reports', 'run', type, runnableBlock(block), period, paging] as const,
    queryFn: async () => {
      const path = `${reportsPath(datasetModule(block.dataset))}/run`;
      const res = await api.post<ReportResult>(path, {
        type,
        block: runnableBlock(block),
        period: period.from || period.to ? period : undefined,
        ...paging,
      });
      return res.data;
    },
    retry: false,
  });

/** Asks again for one analysis, leaving the rest of the report as it is. */
export function useRefreshAnalysis() {
  const queryClient = useQueryClient();
  return (block: ReportBlock) =>
    queryClient.invalidateQueries({
      queryKey: ['reports', 'run', blockKind(block), runnableBlock(block)],
    });
}

/** Runs one block. Each block of a report loads and fails on its own. */
export function useRunReportBlock(
  type: ReportType,
  block: ReportBlock,
  period: ReportPeriod,
  paging?: { page: number; pageSize: number },
) {
  return useQuery({
    ...runReportBlockQuery(type, block, period, paging),
    placeholderData: (previous) => previous,
  });
}

/** The employees a dataset can be narrowed to for these dates. */
export const reportEmployeesQuery = (dataset: string, period: ReportPeriod) =>
  queryOptions({
    queryKey: ['reports', 'employees', dataset, period] as const,
    queryFn: async () => {
      const path = `${reportsPath(datasetModule(dataset))}/employees`;
      const res = await api.post<ReportEmployee[]>(path, {
        dataset,
        period: period.from || period.to ? period : undefined,
      });
      return res.data;
    },
    retry: false,
  });

/** A block's filters in words, with employee ids turned into names. */
export function useFilterCaption(block: ReportBlock, period: ReportPeriod) {
  const byEmployee = block.filters?.some((f) => f.field === EMPLOYEE_FILTER && f.values.length > 0);
  const { data } = useQuery({
    ...reportEmployeesQuery(block.dataset, period),
    enabled: !!byEmployee,
  });
  return filterCaption(block, data && new Map(data.map((e) => [e.id, e.name])));
}

/** Saved reports belong to the platform, not to any one module. */
const SAVED_PATH = '/auth/analytics/reports';
/** Where reports were kept before that: still read, and removed, so none are lost. */
const LEGACY_SAVED_PATH = '/hr/reports/saved';

const savedPath = (source: SavedReportSource = 'platform') =>
  source === 'hr' ? LEGACY_SAVED_PATH : SAVED_PATH;

export function useSavedReports() {
  return useQuery({
    queryKey: ['reports', 'saved'],
    queryFn: async (): Promise<SavedReportSummary[]> => {
      const [current, legacy] = await Promise.all([
        api.get<SavedReportSummary[]>(SAVED_PATH),
        // Older reports are a bonus: a company without them, or an HR that can't be reached, is fine.
        api.get<SavedReportSummary[]>(LEGACY_SAVED_PATH).catch(() => null),
      ]);
      return [
        ...current.data.map((r) => ({ ...r, source: 'platform' as const })),
        ...(legacy?.data ?? []).map((r) => ({ ...r, source: 'hr' as const })),
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
  });
}

export async function fetchSavedReport(id: string, source?: SavedReportSource) {
  const res = await api.get<SavedReport>(`${savedPath(source)}/${id}`);
  return res.data;
}

interface SavePayload {
  name: string;
  description?: string;
  /** Left out, a new report is private and a changed one keeps who sees it. */
  visibility?: ReportVisibility;
  spec: ReportSpec;
}

const toBody = ({ name, description, visibility, spec }: SavePayload) => ({
  name,
  description,
  visibility,
  // Kept for reports saved before analyses could mix tables and charts: every report now is a
  // set of analyses, which is what 'CHART' has always meant.
  type: 'CHART' as const,
  period: spec.period.from || spec.period.to ? spec.period : undefined,
  // Always sent, so taking the last whole-report filter off a saved report takes it off for good.
  filters: spec.filters ?? [],
  blocks: spec.blocks,
});

export function useSaveReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SavePayload) => {
      const res = await api.post<SavedReport>(SAVED_PATH, toBody(payload));
      return res.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}

/**
 * Saves changes to a report. One kept the old way moves to the platform as it is saved: it is
 * written there first, so a failure never loses it, and only then removed from HR.
 */
export function useUpdateSavedReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      source,
      ...payload
    }: SavePayload & { id: string; source?: SavedReportSource }) => {
      if (source === 'hr') {
        // Kept the old way it was seen by everyone, and stays so.
        const created = await api.post<SavedReport>(
          SAVED_PATH,
          toBody({ ...payload, visibility: payload.visibility ?? 'EVERYONE' }),
        );
        await api.delete(`${LEGACY_SAVED_PATH}/${id}`).catch(() => undefined);
        return created.data;
      }
      const res = await api.patch<SavedReport>(`${SAVED_PATH}/${id}`, toBody(payload));
      return res.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}

export function useDeleteSavedReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, source }: { id: string; source?: SavedReportSource }) => {
      await api.delete(`${savedPath(source)}/${id}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}
