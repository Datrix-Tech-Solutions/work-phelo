import type { ReportCatalog, ReportModule } from '@/types/reports';

export const MODULE_LABELS: Record<ReportModule, string> = {
  hr: 'HR',
  marketing: 'Marketing',
  accounting: 'Accounting',
};

/** Dataset keys say whose they are: anything unprefixed is HR's. */
export const datasetModule = (datasetKey: string): ReportModule =>
  datasetKey.startsWith('marketing.')
    ? 'marketing'
    : datasetKey.startsWith('accounting.')
      ? 'accounting'
      : 'hr';

export const reportsPath = (module: ReportModule) => `/${module}/reports`;

/**
 * One catalog out of those the modules answered with, in the order given. Each dataset keeps what
 * its own service can do, as they may not be on the same version.
 */
export function mergeCatalogs(
  catalogs: { module: ReportModule; catalog: ReportCatalog | undefined }[],
): ReportCatalog | undefined {
  const answered = catalogs.flatMap(({ module, catalog }) =>
    catalog ? [{ module, catalog }] : [],
  );
  const [first] = answered;
  if (!first) return undefined;
  return {
    ...first.catalog,
    datasets: answered.flatMap(({ module, catalog }) =>
      catalog.datasets.map((dataset) => ({ ...dataset, module, pivot: catalog.pivot })),
    ),
  };
}
