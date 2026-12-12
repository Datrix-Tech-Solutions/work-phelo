'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { modulesOf, searchDatasets } from '@/lib/analytics/datasetSearch';
import { MODULE_LABELS } from '@/lib/analytics/modules';
import { cn } from '@/lib/utils';
import { ReportCatalog, ReportCatalogDataset, ReportModule } from '@/types/reports';

interface DatasetExplorerProps {
  catalog: ReportCatalog;
  /** The key of the data in use. */
  value: string;
  onChange: (dataset: ReportCatalogDataset) => void;
}

/**
 * Where the data of an analysis is chosen: shown as one line, opened to browse by module or
 * search across names, descriptions and field names. Modules only show when there is more than one.
 */
export function DatasetExplorer({ catalog, value, onChange }: DatasetExplorerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<ReportModule | undefined>();

  const current = catalog.datasets.find((d) => d.key === value);
  const modules = useMemo(() => modulesOf(catalog.datasets), [catalog.datasets]);
  const groups = useMemo(
    () => searchDatasets(catalog.datasets, query, only),
    [catalog.datasets, query, only],
  );
  const several = modules.length > 1;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-bold text-gray-900">Data</span>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-left text-sm hover:border-gray-400"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-gray-900">
            {current?.label ?? 'Pick the data'}
          </span>
          {current && (
            <span className="block truncate text-xs text-gray-500">
              {several && current.module ? `${MODULE_LABELS[current.module]} · ` : ''}
              {current.description}
            </span>
          )}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div className="flex flex-col gap-2 rounded-lg border border-gray-200 p-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden
            />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search data or fields, e.g. salary"
              aria-label="Search data"
              className="w-full rounded-lg border border-gray-200 py-1.5 pl-8 pr-2 text-sm"
            />
          </div>

          {several && (
            <div role="tablist" aria-label="Module" className="flex flex-wrap gap-1">
              {[undefined, ...modules].map((module) => (
                <button
                  key={module ?? 'all'}
                  type="button"
                  role="tab"
                  aria-selected={only === module}
                  onClick={() => setOnly(module)}
                  className={cn(
                    'rounded-full border px-3 py-0.5 text-xs',
                    only === module
                      ? 'border-(--module-btn-bg,var(--color-brand)) font-semibold text-(--module-btn-bg,var(--color-brand))'
                      : 'border-gray-200 text-gray-600 hover:border-gray-400',
                  )}
                >
                  {module ? MODULE_LABELS[module] : 'All'}
                </button>
              ))}
            </div>
          )}

          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {groups.length === 0 && (
              <p className="px-1 text-sm text-gray-500">Nothing matches that.</p>
            )}
            {groups.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                {several && (
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {group.label}
                  </span>
                )}
                {group.datasets.map((dataset) => (
                  <button
                    key={dataset.key}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setQuery('');
                      if (dataset.key !== value) onChange(dataset);
                    }}
                    className={cn(
                      'rounded-md border px-2 py-1.5 text-left hover:border-gray-400',
                      dataset.key === value ? 'border-gray-400 bg-gray-50' : 'border-gray-200',
                    )}
                  >
                    <span className="block text-sm font-medium text-gray-900">{dataset.label}</span>
                    <span className="block text-xs text-gray-500">
                      {dataset.description} · {dataset.fields.length} fields
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
