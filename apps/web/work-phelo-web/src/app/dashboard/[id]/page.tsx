// TENANT LANDING PAGE //

'use client';

import { use, useState } from 'react';
import { useTenant, useTenantUsers, useResendInvite, useTenantBranding } from '@/hooks/useTenants';
import { useToast } from '@/hooks/useToast';
import type { TenantUser } from '@/types/tenant';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Icons } from '@/components/atoms/icons';
import { EmployeeDetailSkeleton } from '@/components/molecules/hr/employees/employeeDetailSkeleton';
import { CompanyBanner } from '@/components/organisms/superadmin/CompanyBanner';
import { CompanyInformationTab } from '@/components/organisms/superadmin/CompanyInformationTab';
import { TenantAuditTable } from '@/components/organisms/superadmin/TenantAuditTable';
import { EditCompanyPanel } from '@/components/organisms/superadmin/EditCompanyPanel';
import { EditAdminPanel } from '@/components/organisms/superadmin/EditAdminPanel';
import { TenantModuleConfigurationTab } from '@/components/organisms/superadmin/TenantModuleConfigurationTab';

const TABS = [
  { key: 'information', label: 'Information' },
  { key: 'configuration', label: 'Module Configuration' },
  { key: 'activities', label: 'Recent Activities' },
];

type TabKey = 'information' | 'configuration' | 'activities';

export default function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  const [editCompanyOpen, setEditCompanyOpen] = useState(false);
  const [editAdminOpen, setEditAdminOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('information');

  const { data: tenant, isLoading: tenantLoading, error: tenantError } = useTenant(id);
  const { data: users = [] } = useTenantUsers(id);
  const { data: branding } = useTenantBranding(id);

  const queryClient = useQueryClient();
  const { mutate: resendInvite, isPending: isResendingInvite } = useResendInvite();
  const toast = useToast();

  const admin = (users as (TenantUser & { _id?: string })[])
    .map((u) => ({ ...u, id: u.id ?? u._id ?? '' }))
    .find((u) => u.role === 'TENANT_ADMIN');

  if (tenantLoading) return <EmployeeDetailSkeleton />;

  if (tenantError || !tenant) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4">
        <p className="text-sm text-red-500">
          {tenantError ? 'Failed to load company. Please try again.' : 'Company not found.'}
        </p>
        <Link href="/dashboard" className="text-sm text-brand hover:underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const invitePending = admin && ['PENDING', 'PENDING_VERIFICATION'].includes(admin.status);

  return (
    <main className="flex-1 min-h-0 overflow-hidden w-full flex flex-col">
      <nav className="flex items-center gap-2 px-6 pt-4 pb-3 text-sm text-gray-400 shrink-0">
        <Link href="/dashboard" className="hover:text-gray-700 transition-colors">
          Companies
        </Link>
        <Icons.ChevronRight className="w-5 h-5" />
        <span className="text-gray-700 font-medium">{tenant.name}</span>
      </nav>

      <div className="px-6 pb-4 shrink-0 relative z-20">
        <CompanyBanner
          tenant={tenant}
          logoUrl={branding?.appLogo.readUrl ?? undefined}
          onEdit={() => setEditCompanyOpen(true)}
          tabs={TABS}
          activeTab={activeTab}
          onTabChange={(tab) => setActiveTab(tab as TabKey)}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Extra top room for the logo that hangs below the banner. */}
        <div className="h-full flex flex-col px-6 pt-8 pb-6">
          {activeTab === 'information' && (
            <CompanyInformationTab
              tenant={tenant}
              admin={admin}
              onEditAdmin={() => setEditAdminOpen(true)}
              onResendInvite={
                invitePending
                  ? () =>
                      resendInvite(id, {
                        onSuccess: () => toast.success('Invite resent successfully'),
                        onError: () => toast.error('Failed to resend invite'),
                      })
                  : undefined
              }
              isResendingInvite={isResendingInvite}
            />
          )}

          {/* Stays mounted so unsaved switches survive a look at another tab. */}
          <div className={activeTab === 'configuration' ? undefined : 'hidden'}>
            <TenantModuleConfigurationTab tenant={tenant} />
          </div>

          {activeTab === 'activities' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <TenantAuditTable tenantId={tenant.id} />
            </div>
          )}
        </div>
      </div>

      <EditCompanyPanel
        isOpen={editCompanyOpen}
        onClose={() => setEditCompanyOpen(false)}
        tenant={{
          id: tenant.id,
          name: tenant.name,
          size: tenant.size,
          industry: tenant.industry,
          country: tenant.country,
          address: tenant.address,
          phone: tenant.phone,
        }}
      />

      <EditAdminPanel
        isOpen={editAdminOpen}
        onClose={() => setEditAdminOpen(false)}
        tenantId={tenant.id}
        admin={
          admin ? { name: `${admin.firstName} ${admin.lastName}`, email: admin.email } : undefined
        }
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['tenant-users', id] })}
      />
    </main>
  );
}
