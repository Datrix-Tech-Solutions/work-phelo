//SUPER ADMIN PORTAL

'use client';

import { useState, useMemo } from 'react';
import { useTenants, useDeleteTenant } from '@/hooks/useTenants';
import { useLoadingRouter as useRouter } from '@/hooks/useLoadingRouter';
import { WelcomeBanner } from '@/components/molecules/shared/WelcomeBanner';
import { KpiCard } from '@/components/molecules/reinsurance/stats/KpiCard';
import { DataTable, Column } from '@/components/organisms/shared/DataTable';
import { StatusBadge } from '@/components/molecules/shared/StatusBadge';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { AddCompanyForm } from '@/components/organisms/superadmin/AddCompanyForm';
import { useAuthStore } from '@/store/auth.store';
import { RowsPerPageSelect } from '@/components/organisms/superadmin/RowsPerPageSelect';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { Company } from '@/types/tenant';
import { toCompany } from '@/lib/tenantRows';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { CompanyListPanel } from '@/components/organisms/superadmin/CompanyListPanel';
import { RecruitersTable } from '@/components/organisms/superadmin/RecruitersTable';
import { Building2, CalendarPlus, ShieldCheck, ShieldX } from 'lucide-react';

const DEFAULT_PAGE_SIZE = 15;

type StatList = 'suspended' | 'new';

const STAT_LISTS: Record<StatList, { title: string; empty: string }> = {
  suspended: { title: 'Suspended Companies', empty: 'No companies are suspended.' },
  new: { title: 'New This Month', empty: 'No companies joined this month.' },
};

const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'PENDING', label: 'Pending' },
];

const TABS = [
  { key: 'companies', label: 'Companies' },
  { key: 'recruiters', label: 'Recruiters' },
];

const COLUMNS: Column<Company>[] = [
  {
    key: 'name',
    label: 'Company name',
    width: '2.5fr',
    render: (row) => (
      <div className="flex flex-col">
        <span className="text-sm font-medium text-gray-900">{row.name}</span>
        {row.email && <span className="text-xs text-gray-400">{row.email}</span>}
      </div>
    ),
  },
  { key: 'dateCreated', label: 'Date Created', width: '1.2fr' },
  { key: 'contact', label: 'Contact Number', width: '1.2fr' },
  { key: 'industry', label: 'Industry', width: '1fr' },
  {
    key: 'status',
    label: 'Status',
    width: '1fr',
    render: (row) => <StatusBadge status={row.status} />,
  },
];

export default function AdminDashboardPage() {
  const router = useRouter();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('companies');
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);

  const { mutate: deleteTenant, isPending: isDeleting } = useDeleteTenant();

  const handleDelete = () => {
    if (!deleteTarget) return;
    deleteTenant(deleteTarget.id, {
      onSuccess: () => {
        toast.success(`${deleteTarget.name} deleted`);
        setDeleteTarget(null);
      },
      onError: (err) => toast.error(extractError(err, 'Failed to delete company')),
    });
  };

  /* ── Fetch companies (recruiters from the careers site have their own tab) ── */
  const { data: apiData, isLoading } = useTenants('PLATFORM');

  const allCompanies: Company[] = useMemo(() => (apiData ?? []).map(toCompany), [apiData]);

  /* ── Client-side search / filter ── */
  const filtered = useMemo(() => {
    let data = allCompanies;
    if (search) {
      const q = search.toLowerCase();
      data = data.filter(
        (c) =>
          c.name?.toLowerCase().includes(q) ||
          c.contact?.includes(q) ||
          c.industry?.toLowerCase().includes(q),
      );
    }
    if (filter) data = data.filter((c) => c.status === filter);
    return data;
  }, [allCompanies, search, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageData = filtered.slice((page - 1) * pageSize, page * pageSize);

  /* ── Stats ── */
  const suspended = useMemo(
    () => allCompanies.filter((c) => c.status === 'SUSPENDED'),
    [allCompanies],
  );
  const newThisMonth = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear().toString();
    const month = now.toLocaleString('en-US', { month: 'short' });
    return allCompanies.filter(
      (c) => c.dateCreated.includes(year) && c.dateCreated.includes(month),
    );
  }, [allCompanies]);
  const stats = {
    total: allCompanies.length,
    active: allCompanies.filter((c) => c.status === 'ACTIVE').length,
    inactive: suspended.length,
    newMonth: newThisMonth.length,
  };

  // Kept apart from the open state, so the panel keeps its list while it slides shut.
  const [statList, setStatList] = useState<StatList>('new');
  const [statOpen, setStatOpen] = useState(false);
  const openStat = (list: StatList) => {
    setStatList(list);
    setStatOpen(true);
  };

  const firstName = user?.firstName ?? 'Admin';

  return (
    <>
      <main className="flex-1 w-full px-6 py-6 flex flex-col gap-4 min-h-0 overflow-y-auto *:shrink-0">
        {/* Welcome banner */}
        <WelcomeBanner userName={firstName} />

        <TabBar tabs={TABS} activeTab={activeTab} onTabChange={setActiveTab} />

        {activeTab === 'recruiters' ? (
          <RecruitersTable />
        ) : (
          <>
            {/* Stat cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                label="Total Companies"
                iconColor="#2a78d6"
                value={stats.total}
                icon={Building2}
                isLoading={isLoading}
              />
              <KpiCard
                label="Active"
                iconColor="#10b981"
                value={stats.active}
                icon={ShieldCheck}
                isLoading={isLoading}
              />
              <KpiCard
                label="Suspended"
                iconColor="#ef4444"
                value={stats.inactive}
                icon={ShieldX}
                onClick={() => openStat('suspended')}
                selected={statOpen && statList === 'suspended'}
                isLoading={isLoading}
              />
              <KpiCard
                label="New This Month"
                iconColor="#a855f7"
                value={stats.newMonth}
                icon={CalendarPlus}
                onClick={() => openStat('new')}
                selected={statOpen && statList === 'new'}
                isLoading={isLoading}
              />
            </div>

            {/* Companies table */}
            <DataTable
              columns={COLUMNS}
              data={pageData}
              isLoading={isLoading}
              searchPlaceholder="Search company name, phone, or industry..."
              onSearch={(q) => {
                setSearch(q);
                setPage(1);
              }}
              onRowClick={(row) => router.push(`/dashboard/${row.id}`)}
              extraFilters={
                <div className="w-44">
                  <SearchSelect
                    size="sm"
                    placeholder="Status"
                    allLabel="All statuses"
                    showAllOption
                    options={STATUS_OPTIONS}
                    value={filter}
                    onChange={(v) => {
                      setFilter(v);
                      setPage(1);
                    }}
                  />
                </div>
              }
              onExport={() => console.log('export')}
              actionButton={{ label: 'New Company', onClick: () => setPanelOpen(true) }}
              rowActions={(row) => [
                { label: 'View', onClick: () => router.push(`/dashboard/${row.id}`) },
                { label: 'Delete', danger: true, onClick: () => setDeleteTarget(row) },
              ]}
              emptyMessage="No companies onboarded"
              toolbarTrailing={
                <RowsPerPageSelect
                  value={pageSize}
                  onChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              }
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </>
        )}
      </main>

      {/* Add Company side panel */}
      <AddCompanyForm isOpen={panelOpen} onClose={() => setPanelOpen(false)} />

      <CompanyListPanel
        isOpen={statOpen}
        onClose={() => setStatOpen(false)}
        title={STAT_LISTS[statList].title}
        emptyMessage={STAT_LISTS[statList].empty}
        companies={statList === 'suspended' ? suspended : newThisMonth}
        onSelect={(company) => router.push(`/dashboard/${company.id}`)}
      />

      <Modal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Company"
        description={`Are you sure you want to delete "${deleteTarget?.name}"? This action cannot be undone.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={isDeleting}
              loadingText="Deleting..."
              onClick={handleDelete}
            >
              Delete Company
            </Button>
          </div>
        }
      />
    </>
  );
}
