'use client';

import { Toggle } from '@/components/atoms/Toggle';
import { useApprovalSettings } from '@/hooks/inventory/useApprovalSettings';
import { useApprovalVerification } from '@/hooks/inventory/useApprovalVerification';
import { useUserNames } from '@/hooks/inventory/useUserNames';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { formatDate } from '@/lib/formatters';
import { useAuthStore } from '@/store/auth.store';

export default function InventoryApprovalSettingsPage() {
  const toast = useToast();
  const role = useAuthStore((s) => s.user?.role);
  const isAdmin = role === 'TENANT_ADMIN' || role === 'SUPER_ADMIN';
  const { settings, isError, changeSettings, isChanging } = useApprovalSettings();
  const { verifyThen, verificationModal } = useApprovalVerification();
  const userName = useUserNames();

  if (!isAdmin) {
    return <p className="text-sm text-gray-500">Only a company admin can change this setting.</p>;
  }
  if (isError) {
    return (
      <p className="text-sm text-red-500">Could not load the setting. Refresh to try again.</p>
    );
  }

  const onFailed = (err: unknown) => toast.error(extractError(err, 'Could not save the setting'));

  const change = (requireCode: boolean) => {
    if (requireCode) {
      changeSettings({ requireCode })
        .then(() => toast.success('Approval codes are on'))
        .catch(onFailed);
      return;
    }
    verifyThen({
      path: '/approval-settings',
      subject: 'approval codes',
      wording: {
        title: 'Turn off approval codes',
        purpose: 'turn off approval codes',
        confirm: 'Verify and turn off',
      },
      approve: async (proof) => {
        await changeSettings({ requireCode, ...proof });
        toast.success('Approval codes are off');
      },
      onFailed,
    });
  };

  return (
    <div className="max-w-2xl">
      <div className="flex items-start justify-between gap-4 rounded-xl border border-gray-200 p-4">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Require a code for approvals</h2>
          <p className="mt-1 text-sm text-gray-500">
            Approving a purchase order, transfer or stock movement asks for a code emailed to the
            approver. Turning this off needs a code sent to you.
          </p>
          {settings?.updatedBy && settings.updatedAt && (
            <p className="mt-2 text-xs text-gray-500">
              Last changed by {userName(settings.updatedBy)} on {formatDate(settings.updatedAt)}
            </p>
          )}
        </div>
        <Toggle
          label="Require a code for approvals"
          enabled={settings?.requireCode ?? true}
          disabled={!settings || isChanging}
          onChange={change}
        />
      </div>
      {verificationModal}
    </div>
  );
}
