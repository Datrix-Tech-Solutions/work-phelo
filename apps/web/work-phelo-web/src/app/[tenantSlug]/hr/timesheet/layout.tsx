'use client';

import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth.store';
import { useNavRailStore } from '@/store/navRail.store';
import { TopNav } from '@/components/organisms/shared/TopNav';
import { Sidebar } from '@/components/organisms/shared/Sidebar';
import { ModuleRail } from '@/components/organisms/shared/ModuleRail';
import { useTimesheetSidebarGroups } from '@/hooks/hr/useTimesheetSidebarGroups';
import { useHrSidebarGroups } from '@/hooks/hr/useHrSidebarGroups';
import { AppBackground } from '@/components/atoms/AppBackground';
import { DailyGoalCelebration } from '@/components/organisms/hr/timesheet/DailyGoalCelebration';
import { useModuleThemeScope } from '@/hooks';

/**
 * Time Sheet's own layout and sidebar, same pattern as Projects/Payroll/Leave. HR's layout
 * hands off its chrome to this one for anything under /hr/timesheet — see the pathname
 * check in hr/layout.tsx.
 */
export default function TimesheetLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = use(params);
  useModuleThemeScope('hr');
  const user = useAuthStore((s) => s.user);
  const firstName = user?.firstName ?? 'User';
  const initials = `${firstName[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase();

  const [collapsed, setCollapsed] = useState(true);

  const router = useRouter();
  const enabled = Boolean(user?.featureConfig?.hr?.timesheet);
  useEffect(() => {
    if (user !== null && !enabled) router.replace(`/${tenantSlug}/hr/home`);
  }, [user, enabled, router, tenantSlug]);

  const { groups } = useTimesheetSidebarGroups(tenantSlug);

  // Parked, icon-only HR rail — same as the one shown from Accounting/Operations/Payroll.
  const hasVisitedHr = useNavRailStore((s) => s.hasVisitedHr);
  const parkedHrGroups = useHrSidebarGroups(tenantSlug, 'hr');

  // Keeps the pages, and their requests, from loading for a company without the feature.
  if (!enabled) return null;

  return (
    <AppBackground className="h-dvh overflow-hidden flex flex-col layout-hr">
      <TopNav
        showMenuButton
        onMenuClick={() => setCollapsed((v) => !v)}
        userInitials={initials}
        logoVariant="image"
      />
      <div className="flex flex-1 min-h-0 relative">
        {hasVisitedHr && <ModuleRail groups={parkedHrGroups} />}
        <Sidebar groups={groups} collapsed={collapsed} />
        {!collapsed && (
          <div
            className="absolute inset-0 bg-black/40 z-30 md:hidden"
            onClick={() => setCollapsed(true)}
          />
        )}
        <main
          className="flex-1 min-h-0 min-w-0 overflow-y-auto flex flex-col"
          onClick={() => {
            if (!collapsed) setCollapsed(true);
          }}
        >
          {children}
        </main>
      </div>
      <DailyGoalCelebration />
    </AppBackground>
  );
}
