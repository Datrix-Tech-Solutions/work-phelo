import { MODULE_LABELS } from '@/lib/analytics/modules';
import { ReportCatalogDataset, ReportModule } from '@/types/reports';

export interface DatasetGroup {
  module: ReportModule | undefined;
  label: string;
  datasets: ReportCatalogDataset[];
}

/** The modules that have data, in the order their data first appears. */
export function modulesOf(datasets: ReportCatalogDataset[]): ReportModule[] {
  return [...new Set(datasets.flatMap((d) => (d.module ? [d.module] : [])))];
}

/**
 * The data that matches a search, grouped by module. A search looks at the name, the description,
 * the module, and the names of the fields, so "salary" finds payroll data. `only` narrows to one

 */
export function searchDatasets(
  datasets: ReportCatalogDataset[],
  query: string,
  only?: ReportModule,
): DatasetGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (d: ReportCatalogDataset) => {
    if (only && d.module !== only) return false;
    const haystack = [
      d.label,
      d.description,
      d.module ? MODULE_LABELS[d.module] : '',
      ...d.fields.map((f) => f.label),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  };

  const groups: DatasetGroup[] = [];
  for (const dataset of datasets.filter(matches)) {
    let group = groups.find((g) => g.module === dataset.module);
    if (!group) {
      group = {
        module: dataset.module,
        label: dataset.module ? MODULE_LABELS[dataset.module] : 'Data',
        datasets: [],
      };
      groups.push(group);
    }
    group.datasets.push(dataset);
  }
  return groups;
}
