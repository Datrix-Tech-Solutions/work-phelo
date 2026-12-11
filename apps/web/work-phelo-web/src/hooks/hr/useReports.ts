import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { datasetModule, mergeCatalogs, reportsPath } from '@/lib/analytics/modules';
import { api } from '@/lib/api';
import { filterCaption } from '@/lib/hr/reportBuilder';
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
  SavedReport,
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
  const hr = useQuery(catalogQuery('hr'));
  const marketing = useQuery({ ...catalogQuery('marketing'), enabled: marketingOn });

  const catalogs = [
    { module: 'hr' as const, catalog: hr.data },
    { module: 'marketing' as const, catalog: marketing.data },
  ];
  if (first === 'marketing') catalogs.reverse();
  // Held back until both have answered, so the list doesn't change under an open form.
  const loading = hr.isLoading || marketing.isLoading;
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
    queryKey: ['reports', 'run', type, block, period, paging] as const,
    queryFn: async () => {
      const path = `${reportsPath(datasetModule(block.dataset))}/run`;
      const res = await api.post<ReportResult>(path, {
        type,
        block,
        period: period.from || period.to ? period : undefined,
        ...paging,
      });
      return res.data;
    },
    retry: false,
  });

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

export function useSavedReports() {
  return useQuery({
    queryKey: ['reports', 'saved'],
    queryFn: async () => {
      const res = await api.get<SavedReportSummary[]>('/hr/reports/saved');
      return res.data;
    },
  });
}

export async function fetchSavedReport(id: string) {
  const res = await api.get<SavedReport>(`/hr/reports/saved/${id}`);
  return res.data;
}

interface SavePayload {
  name: string;
  description?: string;
  spec: ReportSpec;
}

const toBody = ({ name, description, spec }: SavePayload) => ({
  name,
  description,
  type: spec.type,
  period: spec.period.from || spec.period.to ? spec.period : undefined,
  blocks: spec.blocks,
});

export function useSaveReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SavePayload) => {
      const res = await api.post<SavedReport>('/hr/reports/saved', toBody(payload));
      return res.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}

export function useUpdateSavedReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: SavePayload & { id: string }) => {
      const res = await api.patch<SavedReport>(`/hr/reports/saved/${id}`, toBody(payload));
      return res.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}

export function useDeleteSavedReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/hr/reports/saved/${id}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', 'saved'] }),
  });
}
