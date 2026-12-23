'use client';

import { layoutWith } from '@/lib/hr/reportBuilder';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { Skeleton } from '@/components/atoms/Skeleton';
import { ReportLevelFilters } from '@/components/molecules/hr/reports/ReportLevelFilters';
import { ReportBuilderPanel } from '@/components/organisms/hr/reports/ReportBuilderPanel';
import { ReportCanvas } from '@/components/organisms/hr/reports/ReportCanvas';
import { SaveReportModal } from '@/components/organisms/hr/reports/SaveReportModal';
import { Modal } from '@/components/organisms/shared/Modal';
import {
  fetchSavedReport,
  useDeleteSavedReport,
  useReportCatalog,
  useSaveReport,
  useSavedReports,
  useUpdateSavedReport,
} from '@/hooks/hr/useReports';
import { usePermission } from '@/hooks/hr/usePermission';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';
import { formatDate } from '@/lib/formatters';
import { copyAnalysis, newAnalysisId, withIds } from '@/lib/hr/reportBuilder';
import { Permission } from '@/lib/permissionMap';
import { cardClass } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import {
  LayoutHeight,
  LayoutPlaces,
  ReportBlock,
  ReportLevelFilter,
  ReportModule,
  ReportSpec,
  ReportVisibility,
  SavedReportSummary,
} from '@/types/reports';

const EMPTY_SPEC: ReportSpec = { period: {}, blocks: [] };

/** The most analyses a report holds, until the server says otherwise. */
const DEFAULT_MAX_ANALYSES = 12;

interface AnalyticsViewProps {
  tenantSlug: string;
  /** The module whose menu it was opened from. */
  home: ReportModule;
}

/**
 * The Analytics page: one for every module, with the same saved reports whichever way you come.
 * A report is a set of analyses, each drawn from its own data, which can be added, changed,
 * copied, moved and removed one at a time.
 */
export function AnalyticsView({ tenantSlug, home }: AnalyticsViewProps) {
  const router = useRouter();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const canViewReports = usePermission(Permission.VIEW_HR_REPORTS);

  const { data: catalog } = useReportCatalog(home);
  const { data: saved = [], isLoading: savedLoading } = useSavedReports();
  const save = useSaveReport();
  const update = useUpdateSavedReport();
  const remove = useDeleteSavedReport();

  const [spec, setSpec] = useState<ReportSpec>(EMPTY_SPEC);
  const [opened, setOpened] = useState<SavedReportSummary | null>(null);
  /** The analysis being set up: null for a new one. Undefined while the panel is shut. */
  const [panel, setPanel] = useState<{ id: string | null } | null>(null);
  const [saveMode, setSaveMode] = useState<'new' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  // Without the permission this page is not theirs: send them back to where they came from.
  useEffect(() => {
    if (user !== null && !canViewReports) router.replace(`/${tenantSlug}/${home}`);
  }, [user, canViewReports, tenantSlug, home, router]);

  if (!canViewReports) return null;

  const { blocks, period } = spec;
  const reportFilters = spec.filters ?? [];
  const maxAnalyses = catalog?.maxBlocksPerReport ?? DEFAULT_MAX_ANALYSES;
  const canAdd = blocks.length < maxAnalyses;
  const editing = panel?.id ? (blocks.find((b) => b.id === panel.id) ?? null) : null;

  // Only the author or an admin may change a saved report; everyone may open it.
  const canChangeOpened =
    !!opened && (user?.role === 'TENANT_ADMIN' || opened.createdBy === user?.id);

  // Who sees a report is the author's call alone, admins included.
  const isAuthor = !!opened && opened.createdBy === user?.id;
  const isShared = (opened?.visibility ?? 'EVERYONE') === 'EVERYONE';

  const setBlocks = (next: ReportBlock[]) => setSpec((current) => ({ ...current, blocks: next }));
  const changeBlock = (id: string, change: (block: ReportBlock) => ReportBlock) =>
    setSpec((current) => ({
      ...current,
      blocks: current.blocks.map((b) => (b.id === id ? change(b) : b)),
    }));

  const saveAnalysis = (block: ReportBlock) => {
    if (editing?.id) {
      // Its id and width stay its own, whatever else was changed.
      changeBlock(editing.id, (current) => ({ ...block, id: current.id, layout: current.layout }));
    } else {
      // From the latest report, so several added one after another all stay.
      setSpec((current) => ({
        ...current,
        blocks: [...current.blocks, { ...block, id: newAnalysisId() }],
      }));
    }
  };

  const duplicate = (id: string) => {
    const at = blocks.findIndex((b) => b.id === id);
    if (at < 0 || !canAdd) return;
    setBlocks([...blocks.slice(0, at + 1), copyAnalysis(blocks[at]), ...blocks.slice(at + 1)]);
  };

  const openSaved = async (id: string) => {
    const summary = saved.find((r) => r.id === id);
    if (!summary) return;
    try {
      const report = await fetchSavedReport(id, summary.source);
      setOpened(summary);
      setSpec({
        period: report.definition.period ?? {},
        filters: report.definition.filters ?? [],
        blocks: withIds(report.definition.blocks),
      });
    } catch (error) {
      toast.error(apiErrorMessage(error, 'That report could not be opened.'));
    }
  };

  const saveNew = (values: {
    name: string;
    description?: string;
    visibility: ReportVisibility;
  }) => {
    setSaveError(undefined);
    save.mutate(
      { ...values, spec },
      {
        onSuccess: (report) => {
          toast.success('Report saved');
          setOpened({ ...report, source: 'platform' });
          setSaveMode(null);
        },
        onError: (error) => setSaveError(apiErrorMessage(error, 'The report could not be saved.')),
      },
    );
  };

  const saveChanges = () => {
    if (!opened) return;
    update.mutate(
      {
        id: opened.id,
        source: opened.source,
        name: opened.name,
        description: opened.description ?? undefined,
        spec,
      },
      {
        onSuccess: (report) => {
          toast.success('Changes saved');
          // A report kept the old way now has a new home, and so a new id.
          if (report.id !== opened.id) setOpened({ ...report, source: 'platform' });
        },
        onError: (error) => toast.error(apiErrorMessage(error, 'The changes could not be saved.')),
      },
    );
  };

  const changeVisibility = (visibility: ReportVisibility) => {
    if (!opened) return;
    update.mutate(
      {
        id: opened.id,
        source: opened.source,
        name: opened.name,
        description: opened.description ?? undefined,
        visibility,
        spec,
      },
      {
        onSuccess: (report) => {
          toast.success(
            visibility === 'EVERYONE' ? 'Now available to everyone' : 'Now only visible to you',
          );
          setOpened({ ...report, source: 'platform' });
        },
        onError: (error) => toast.error(apiErrorMessage(error, 'That could not be changed.')),
      },
    );
  };

  const confirmDelete = () => {
    if (!opened) return;
    remove.mutate(
      { id: opened.id, source: opened.source },
      {
        onSuccess: () => {
          toast.success('Report deleted');
          setOpened(null);
          setSpec(EMPTY_SPEC);
          setDeleteOpen(false);
        },
        onError: (error) => toast.error(apiErrorMessage(error, 'The report could not be deleted.')),
      },
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto py-6 pr-6 pl-(--page-pl) flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">
            {opened ? opened.name : 'Analytics'}
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {opened?.description ||
              (opened
                ? `Saved by ${opened.createdByName} · ${isShared ? 'Available to everyone' : 'Only you'}`
                : 'Build tables and charts from your data')}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          {saved.length > 0 && (
            <div className="w-56">
              <SearchSelect
                placeholder="Saved reports"
                options={saved.map((r) => ({
                  value: r.id,
                  label: r.name,
                  sublabel: `${r.createdByName}${r.visibility === 'PRIVATE' ? ' · Private' : ''}`,
                }))}
                value={opened?.id ?? ''}
                onChange={(id) => {
                  if (id) void openSaved(id);
                  else {
                    setOpened(null);
                    setSpec(EMPTY_SPEC);
                  }
                }}
              />
            </div>
          )}
          {opened && canChangeOpened && (
            <Button variant="outline" isLoading={update.isPending} onClick={saveChanges}>
              Save changes
            </Button>
          )}
          {opened && isAuthor && (
            <Button
              variant="outline"
              isLoading={update.isPending}
              onClick={() => changeVisibility(isShared ? 'PRIVATE' : 'EVERYONE')}
            >
              {isShared ? 'Make private' : 'Make available to everyone'}
            </Button>
          )}
          {opened && canChangeOpened && (
            <Button variant="ghost" onClick={() => setDeleteOpen(true)}>
              Delete
            </Button>
          )}
          {blocks.length > 0 && (
            <Button variant="outline" onClick={() => setSaveMode('new')}>
              {opened ? 'Save as new' : 'Save report'}
            </Button>
          )}
          <Button disabled={!canAdd} onClick={() => setPanel({ id: null })}>
            Add analysis
          </Button>
        </div>
      </div>

      <div className="grid max-w-md grid-cols-2 gap-2">
        <DatePicker
          label="From"
          value={period.from}
          maxDate={period.to}
          onChange={(from) =>
            setSpec((current) => ({
              ...current,
              period: { ...current.period, from: from || undefined },
            }))
          }
        />
        <DatePicker
          label="To"
          value={period.to}
          minDate={period.from}
          onChange={(to) =>
            setSpec((current) => ({
              ...current,
              period: { ...current.period, to: to || undefined },
            }))
          }
        />
      </div>
      <ReportLevelFilters
        filters={reportFilters}
        blocks={blocks}
        datasets={catalog?.datasets ?? []}
        period={period}
        onChange={(filters: ReportLevelFilter[]) => setSpec((current) => ({ ...current, filters }))}
      />
      {!canAdd && (
        <p className="text-xs text-gray-500">
          A report holds up to {maxAnalyses} analyses. Remove one to add another.
        </p>
      )}

      {blocks.length > 0 ? (
        <ReportCanvas
          blocks={blocks}
          period={period}
          reportFilters={reportFilters}
          datasets={catalog?.datasets ?? []}
          canDuplicate={canAdd}
          onReorder={setBlocks}
          onEdit={(id) => setPanel({ id })}
          onDuplicate={duplicate}
          onRemove={(id) => setBlocks(blocks.filter((b) => b.id !== id))}
          onPlaces={(id, places: LayoutPlaces | undefined) =>
            changeBlock(id, (block) => ({ ...block, layout: layoutWith(block, { places }) }))
          }
          onHeight={(id, height: LayoutHeight | undefined) =>
            changeBlock(id, (block) => ({ ...block, layout: layoutWith(block, { height }) }))
          }
        />
      ) : savedLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className={cardClass('flex flex-col items-center gap-3 px-6 py-14 text-center')}>
          <h3 className="text-sm font-semibold text-gray-900">Nothing on this report yet</h3>
          <p className="max-w-sm text-sm text-gray-500">
            Choose Add analysis to put a table or chart from any of your data on the page, then add
            another from somewhere else.
            {saved.length > 0 ? ' Or open a report that was saved before.' : ''}
          </p>
          {saved.length > 0 && (
            <div className="mt-2 flex w-full max-w-xl flex-col gap-2 text-left">
              {saved.map((report) => (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => void openSaved(report.id)}
                  className={cardClass(
                    'flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-(--surface-hover,var(--color-gray-100))',
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-gray-900">
                      {report.name}
                    </span>
                    <span className="block text-xs text-gray-500">
                      {report.createdByName} · updated {formatDate(report.updatedAt)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <ReportBuilderPanel
        isOpen={panel !== null}
        onClose={() => setPanel(null)}
        catalog={catalog}
        period={period}
        analysis={editing}
        startFrom={blocks.at(-1)?.dataset}
        onSave={saveAnalysis}
        canAddAnother={blocks.length + 1 < maxAnalyses}
        onPeriodChange={(next) => setSpec((current) => ({ ...current, period: next }))}
      />

      <SaveReportModal
        isOpen={saveMode === 'new'}
        onClose={() => {
          setSaveMode(null);
          setSaveError(undefined);
        }}
        isSaving={save.isPending}
        error={saveError}
        initialName={opened ? `${opened.name} copy` : ''}
        initialDescription={opened?.description ?? ''}
        onSave={saveNew}
      />

      <Modal
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this report?"
        description="It will be removed for everyone. This can't be undone."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" isLoading={remove.isPending} onClick={confirmDelete}>
              Delete
            </Button>
          </div>
        }
      />
    </div>
  );
}
