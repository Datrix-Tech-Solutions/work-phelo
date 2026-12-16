'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, MoreHorizontal, Pencil } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { getInitials } from '@/components/atoms/Avatar';
import { ProfileBannerTabs } from '@/components/molecules/hr/employees/ProfileBannerTabs';
import { StatusBadge } from '@/components/molecules/shared/StatusBadge';
import { Modal } from '@/components/organisms/shared/Modal';
import {
  useApproveTenant,
  useDeactivateTenant,
  useDeleteTenant,
  useUploadTenantBrandingAsset,
} from '@/hooks/useTenants';
import { useLoadingRouter as useRouter } from '@/hooks/useLoadingRouter';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { cn } from '@/lib/utils';
import type { Tenant } from '@/types/tenant';

interface CompanyBannerProps {
  tenant: Tenant;
  logoUrl?: string;
  onEdit: () => void;
  tabs: { key: string; label: string }[];
  activeTab: string;
  onTabChange: (key: string) => void;
}

const MENU_ITEM =
  'flex w-full items-center px-4 py-2 text-left text-sm font-medium transition-colors hover:bg-gray-50 disabled:opacity-50';

/** Profile header of a company, laid out like the employee profile banner. */
export function CompanyBanner({
  tenant,
  logoUrl,
  onEdit,
  tabs,
  activeTab,
  onTabChange,
}: CompanyBannerProps) {
  const { id, name, slug, status, phone, email } = tenant;
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const { mutate: suspend, isPending: isSuspending } = useDeactivateTenant();
  const { mutate: activate, isPending: isActivating } = useApproveTenant();
  const { mutate: deleteTenant, isPending: isDeleting } = useDeleteTenant();
  const { mutate: uploadLogo, isPending: isUploadingLogo } = useUploadTenantBrandingAsset(
    id,
    'app-logo',
  );

  const logoInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const isSuspended = status === 'SUSPENDED';

  const toggleStatus = () => {
    setMenuOpen(false);
    const run = isSuspended ? activate : suspend;
    run(id, {
      onSuccess: () => {
        toast.success(`${name} ${isSuspended ? 'activated' : 'suspended'}`);
        queryClient.invalidateQueries({ queryKey: ['tenant', id] });
      },
      onError: (err) => toast.error(extractError(err, 'Failed to update company status')),
    });
  };

  const handleLogo = (file: File | undefined) => {
    if (!file) return;
    uploadLogo(file, {
      onSuccess: () => toast.success('Logo uploaded'),
      onError: () => toast.error('Failed to upload logo'),
    });
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const handleDelete = () =>
    deleteTenant(id, {
      onSuccess: () => {
        toast.success(`${name} deleted`);
        router.push('/dashboard');
      },
      onError: (err) => toast.error(extractError(err, 'Failed to delete company')),
    });

  const contacts = [`app.workphelo.com/${slug}`, email, phone].filter(Boolean);

  return (
    <div className="relative w-full rounded-card rounded-t-none bg-brand">
      <div className="relative flex items-end gap-4 px-5 pt-13 pb-3 sm:px-6 sm:pt-17 lg:pt-20">
        <div className="relative w-36 shrink-0 self-stretch">
          <div className="absolute left-0 bottom-0 z-10 translate-y-7">
            <div className="relative">
              <div className="flex h-36 w-36 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-md ring-2 ring-white/20">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt={`${name} logo`}
                    className="h-full w-full object-contain p-3"
                  />
                ) : (
                  <span className="text-3xl font-semibold text-brand">{getInitials(name)}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                disabled={isUploadingLogo}
                aria-label="Change company logo"
                className="absolute -bottom-1.5 -right-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-gray-700 shadow-md ring-1 ring-black/5 transition-colors hover:bg-gray-50 disabled:animate-pulse"
              >
                <Camera className="h-4 w-4" />
              </button>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => handleLogo(e.target.files?.[0])}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0 self-stretch flex flex-col">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-base font-bold text-white">{name}</h1>
              <StatusBadge status={status} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-xs text-white/60">
              {contacts.map((contact, i) => (
                <span key={contact} className="flex items-center gap-2.5">
                  {i > 0 && <span className="text-white/30">·</span>}
                  {contact}
                </span>
              ))}
            </div>
          </div>
          <ProfileBannerTabs
            className="mt-auto translate-y-3 pt-2"
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={onTabChange}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" onClick={onEdit} className="gap-2">
            Edit
            <Pencil className="w-4 h-4" />
          </Button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="More actions"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/40 text-white transition-colors hover:bg-white/10"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-30 mt-1 min-w-44 overflow-hidden rounded-xl bg-white py-1 shadow-lg ring-1 ring-black/5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={toggleStatus}
                  disabled={isSuspending || isActivating}
                  className={cn(MENU_ITEM, isSuspended ? 'text-green-700' : 'text-amber-600')}
                >
                  {isSuspended ? 'Activate' : 'Suspend'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setConfirmDelete(true);
                    setMenuOpen(false);
                  }}
                  className={cn(MENU_ITEM, 'text-red-700')}
                >
                  Delete Company
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete Company"
        description={`Are you sure you want to delete "${name}"? This action cannot be undone.`}
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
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
    </div>
  );
}
