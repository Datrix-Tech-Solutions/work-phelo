'use client';

import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import {
  useEmployee,
  useEmployeeOptions,
  useEmployeeSystemAccess,
  useGrantEmployeeAccess,
  useResendEmployeeInvite,
  useResignationRecord,
} from '@/hooks/hr/useEmployees';
import {
  useAssignAsset,
  useAsset,
  useAvailableAssets,
  useUnassignAsset,
} from '@/hooks/hr/useAssets';
import { useEmployeeProjects } from '@/hooks/hr/useProjects';
import { usePermission } from '@/hooks/hr/usePermission';
import { Permission } from '@/lib/permissionMap';
import {
  useAssignPermissionSet,
  usePermissionSets,
  useRemovePermissionSet,
  useUserPermissions,
} from '@/hooks/hr/useRoles';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { SendInviteModal } from '@/components/organisms/hr/employee/SendInviteModal';
import { Breadcrumb } from '@/components/molecules/hr/employees/employeebreadcrumps';
import { ProfileBanner } from '@/components/molecules/hr/employees/ProfileBanner';
import { EmployeeDetailSidebar } from '@/components/molecules/hr/employees/EmployeeDetailSidebar';
import { PersonalInformationSection } from '@/components/molecules/hr/employees/PersonalInformationSection';
import { cardClass } from '@/lib/utils';
import { EmployeeAssessmentsSection } from '@/components/molecules/hr/employees/EmployeeAssessmentsSection';
import { ObjectivesSection } from '@/components/molecules/hr/employees/ObjectivesSection';
import { PerformanceTab } from '@/components/molecules/hr/employees/PerformanceTab';
import { EmployeeLeaveBalancesSection } from '@/components/molecules/hr/employees/EmployeeLeaveBalancesSection';
import { EmployeeProjectsSection } from '@/components/molecules/hr/employees/EmployeeProjectsSection';
import { useAuthStore } from '@/store/auth.store';
import { AssetsSection } from '@/components/molecules/hr/employees/assetSection';
import { EmployeeDetailSkeleton } from '@/components/molecules/hr/employees/employeeDetailSkeleton';
import {
  EmployeeDetailPanels,
  type EmployeeDetailPanel,
} from '@/components/organisms/hr/employee/EmployeeDetailPanels';
import { AssetDetailPanel } from '@/components/organisms/hr/assets/AssetDetailPanel';
import { TransferAssetPanel } from '@/components/organisms/hr/assets/TransferAssetPanel';
import { UnassignAssetModal } from '@/components/organisms/hr/assets/UnassignAssetModal';
import { EmployeeDocumentsTab } from '@/components/molecules/hr/employees/EmployeeDocumentsTab';
import { pageBreadcrumb, pagePx, pageContent } from '@/lib/layout';

type EmployeeTab = 'personal' | 'performance' | 'documents';

const TABS = [
  { key: 'personal', label: 'Personal' },
  { key: 'performance', label: 'Performance' },
  { key: 'documents', label: 'Documents' },
];

const NOTIFY_DELAY_MS = 30 * 60 * 1000;

export default function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ tenantSlug: string; id: string }>;
}) {
  const { tenantSlug, id } = use(params);
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<EmployeeTab>('personal');
  const [activePanel, setActivePanel] = useState<EmployeeDetailPanel | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [unassignOpen, setUnassignOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  // Same rule as the employee directory cards.
  const canEditEmployee = usePermission(Permission.UPDATE_EMPLOYEE);
  const canOffboardEmployee = usePermission(Permission.OFFBOARD_EMPLOYEE);
  const canViewDetail = canEditEmployee || canOffboardEmployee;
  const { data: employee, isLoading, error } = useEmployee(id, { enabled: canViewDetail });
  const { data: employeeProjects = [] } = useEmployeeProjects(id);
  const { data: resignationRecord } = useResignationRecord(id);
  const { data: allHrEmployees = [] } = useEmployeeOptions();
  const { data: availableAssets = [] } = useAvailableAssets();
  const { data: selectedAsset } = useAsset(selectedAssetId ?? '');
  const { mutate: unassignAsset, isPending: isUnassigningAsset } = useUnassignAsset();
  const { mutate: assignAsset } = useAssignAsset();
  const { data: userPermsRaw } = useUserPermissions(employee?.userId ?? '');

  const canGrantPermission = usePermission(Permission.GRANT_PERMISSION);
  const canAssignAsset = usePermission(Permission.ASSIGN_ASSET);
  const canReadAllLeaves = usePermission(Permission.READ_ALL_LEAVES);
  const canReadProjects = usePermission(Permission.READ_PROJECTS);

  const { data: permissionSets = [] } = usePermissionSets({ enabled: canGrantPermission });
  const { mutate: resendInvite, isPending: isResending } = useResendEmployeeInvite();
  const { mutate: assignPermissionSet, isPending: isAssigningPermissionSet } =
    useAssignPermissionSet();
  const { mutate: removePermissionSet, isPending: isRemovingPermissionSet } =
    useRemovePermissionSet();

  const canInviteUser = usePermission(Permission.INVITE_USER);
  const canSendInvite = canEditEmployee && canInviteUser;
  const needsInvite = canSendInvite && !!employee && !employee.userId;
  const { data: systemAccess, isLoading: isLoadingAccess } = useEmployeeSystemAccess(id, {
    enabled: needsInvite,
  });
  const grantAccess = useGrantEmployeeAccess();
  const queryClient = useQueryClient();

  // The account is linked in the background; reload the employee once it is.
  const linkedUserId = systemAccess?.userId;
  useEffect(() => {
    if (needsInvite && linkedUserId) {
      queryClient.invalidateQueries({ queryKey: ['employees', id], exact: true });
    }
  }, [needsInvite, linkedUserId, id, queryClient]);

  const inviteState = (() => {
    if (!needsInvite || isLoadingAccess) return undefined;
    // Without the status (no permission to read it), remember what was sent from this page.
    if (!systemAccess) {
      const sent = grantAccess.isSuccess && grantAccess.variables?.employeeId === id;
      return sent ? 'sending' : 'available';
    }
    if (systemAccess.status === 'NONE') return 'available';
    if (systemAccess.status === 'PROVISIONING') return 'sending';
    if (systemAccess.status === 'PROVISIONING_FAILED') return 'failed';
    return undefined;
  })();

  const toast = useToast();
  const canAccessProjects = Boolean(useAuthStore((s) => s.user)?.featureConfig?.hr?.projects);

  const userPermsTyped = userPermsRaw as
    | {
        permissionSets?: { id: string; name: string }[];
        directPermissions?: { resourceName: string; action: string }[];
      }
    | undefined;
  const assignedSets = userPermsTyped?.permissionSets ?? [];
  const directPermissions = userPermsTyped?.directPermissions ?? [];
  const customPermissionSets = permissionSets.filter((s) => !s.isSystem);
  const roles = assignedSets.map((s) => s.name);

  const managerName = (() => {
    if (!employee?.managerId) return undefined;
    const mgr = allHrEmployees.find((e) => e.id === employee.managerId);
    return mgr ? `${mgr.firstName} ${mgr.lastName}` : undefined;
  })();

  const hrIsNotified =
    resignationRecord?.status === 'PENDING' &&
    // eslint-disable-next-line react-hooks/purity
    Date.now() - new Date(resignationRecord.submittedAt).getTime() >= NOTIFY_DELAY_MS;

  const handleResendInvite = () =>
    resendInvite(id, {
      onSuccess: () => toast.success('Invite resent successfully'),
      onError: () => toast.error('Failed to resend invite'),
    });

  const handleSendInvite = (email: string) =>
    grantAccess.mutate(
      { employeeId: id, email },
      {
        onSuccess: () => {
          toast.success('Invite queued');
          setInviteOpen(false);
        },
        onError: (err) => toast.error(extractError(err, 'Failed to send invite')),
      },
    );

  const handleAssignPermissionSet = (permissionSetId: string) => {
    if (!employee?.userId) return;
    assignPermissionSet(
      { userId: employee.userId, permissionSetId },
      {
        onSuccess: () => toast.success('Permission set assigned successfully'),
        onError: () => toast.error('Failed to assign permission set'),
      },
    );
  };

  const handleRemovePermissionSet = (permissionSetId: string) => {
    if (!employee?.userId) return;
    removePermissionSet(
      { userId: employee.userId, permissionSetId },
      {
        onSuccess: () => toast.success('Permission set removed successfully'),
        onError: () => toast.error('Failed to remove permission set'),
      },
    );
  };

  if (!canViewDetail) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 text-center text-sm text-gray-400">
        You don&apos;t have permission to access this. Contact your administrator.
      </div>
    );
  }

  if (isLoading) return <EmployeeDetailSkeleton />;

  if (!employee) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    return (
      <div className="p-4 sm:p-6 lg:p-8 text-center text-sm text-gray-400">
        {status === 403
          ? "You don't have permission to access this. Contact your administrator."
          : 'Employee not found.'}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Breadcrumb */}
      <div className={`${pageBreadcrumb} shrink-0`}>
        <Breadcrumb tenantSlug={tenantSlug} name={`${employee.firstName} ${employee.lastName}`} />
      </div>

      {/* Banner */}
      <div className={`${pagePx} pb-4 sm:pb-6 shrink-0 relative z-20`}>
        <ProfileBanner
          color="#0047AB"
          employee={employee}
          hasPendingResignation={hrIsNotified}
          canEdit={canEditEmployee}
          onEdit={() => setActivePanel('edit')}
          onOffboard={canOffboardEmployee ? () => setActivePanel('offboard') : undefined}
          // Resigning is self-service (profile page); HR only sees a pending one to review.
          onResign={hrIsNotified ? () => setActivePanel('resign') : undefined}
          onResendInvite={handleResendInvite}
          isResending={isResending}
          invite={
            inviteState ? { state: inviteState, onSend: () => setInviteOpen(true) } : undefined
          }
          tabs={TABS}
          activeTab={activeTab}
          onTabChange={(tab) => setActiveTab(tab as EmployeeTab)}
        />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className={pageContent}>
          {activeTab === 'personal' && (
            <div className="flex flex-col lg:flex-row gap-6 items-start">
              <div className={cardClass('shrink-0 w-full lg:w-80 p-4')}>
                <PersonalInformationSection employee={employee} showNationalId />
              </div>
              <div className="flex-1 min-w-0 flex flex-col gap-4">
                <EmployeeDetailSidebar
                  employee={employee}
                  managerName={managerName}
                  roles={roles}
                  canEditRoles={canGrantPermission}
                  canManagePermissions={canGrantPermission}
                  onEditRoles={() => setActivePanel('roles')}
                  onManageRoles={
                    canGrantPermission
                      ? () => router.push(`/${tenantSlug}/hr/hrmanagement/roles`)
                      : undefined
                  }
                  onManagePermissions={() => setActivePanel('permissions')}
                  directPermissions={directPermissions}
                />
                {canReadAllLeaves && (
                  <EmployeeLeaveBalancesSection
                    employeeId={employee.id}
                    onManage={() => router.push(`/${tenantSlug}/hr/leave`)}
                  />
                )}
                {canAccessProjects && (
                  <EmployeeProjectsSection
                    employeeId={employee.id}
                    canOpenProjects={canReadProjects}
                  />
                )}
                <AssetsSection
                  assets={employee.assets ?? []}
                  onAssignAsset={canAssignAsset ? () => setActivePanel('assign-asset') : undefined}
                  onManage={() => router.push(`/${tenantSlug}/hr/assets`)}
                  onSelectAsset={(a) => setSelectedAssetId(a.id)}
                />
              </div>
            </div>
          )}
          {activeTab === 'performance' && (
            <PerformanceTab
              objectives={
                <ObjectivesSection employeeId={employee.id} projects={employeeProjects} />
              }
              assessments={<EmployeeAssessmentsSection employeeId={employee.id} />}
            />
          )}
          {activeTab === 'documents' && <EmployeeDocumentsTab employee={employee} />}
        </div>
      </div>

      {inviteOpen && (
        <SendInviteModal
          employeeName={`${employee.firstName} ${employee.lastName}`}
          defaultEmail={employee.email ?? ''}
          isSending={grantAccess.isPending}
          onClose={() => setInviteOpen(false)}
          onSend={handleSendInvite}
        />
      )}

      <AssetDetailPanel
        isOpen={!!selectedAssetId}
        onClose={() => setSelectedAssetId(null)}
        asset={selectedAsset ?? null}
        canAssign={canAssignAsset}
        onUnassign={() => setUnassignOpen(true)}
        onTransfer={() => setTransferOpen(true)}
      />

      <TransferAssetPanel
        isOpen={transferOpen}
        onClose={() => setTransferOpen(false)}
        asset={selectedAsset ?? null}
        employees={allHrEmployees.filter((e) =>
          ['ACTIVE', 'PROBATION'].includes(e.employmentStatus),
        )}
        onTransfer={(assetId, employeeId) =>
          assignAsset(
            { assetId, employeeId },
            {
              onSuccess: () => {
                toast.success('Asset transferred successfully');
                setTransferOpen(false);
                setSelectedAssetId(null);
              },
              onError: () => toast.error('Failed to transfer asset'),
            },
          )
        }
      />

      <UnassignAssetModal
        isOpen={unassignOpen}
        onClose={() => setUnassignOpen(false)}
        asset={selectedAsset ?? null}
        isLoading={isUnassigningAsset}
        onConfirm={(assetId) =>
          unassignAsset(assetId, {
            onSuccess: () => {
              toast.success('Asset unassigned successfully');
              setUnassignOpen(false);
              setSelectedAssetId(null);
            },
            onError: () => toast.error('Failed to unassign asset'),
          })
        }
      />

      <EmployeeDetailPanels
        activePanel={activePanel}
        onClose={() => setActivePanel(null)}
        employee={employee}
        allHrEmployees={allHrEmployees}
        availableAssets={availableAssets}
        customPermissionSets={customPermissionSets}
        assignedSets={assignedSets}
        isAssigningPermissionSet={isAssigningPermissionSet}
        isRemovingPermissionSet={isRemovingPermissionSet}
        onAssignPermissionSet={handleAssignPermissionSet}
        onRemovePermissionSet={handleRemovePermissionSet}
      />
    </div>
  );
}
