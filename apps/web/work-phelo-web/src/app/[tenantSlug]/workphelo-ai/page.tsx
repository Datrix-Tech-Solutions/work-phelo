'use client';

import { TopNav } from '@/components/organisms/shared/TopNav';
import { AppBackground } from '@/components/atoms/AppBackground';
import { WorkPheloAiPage } from '@/components/organisms/ai/WorkPheloAiPage';
import { useAuthStore } from '@/store/auth.store';

/** For pages outside a module, which have no side menu to keep. */
export default function Page() {
  const user = useAuthStore((s) => s.user);
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase();

  return (
    <AppBackground className="h-dvh overflow-hidden flex flex-col">
      <TopNav userInitials={initials} />
      <main className="flex-1 min-h-0 flex flex-col">
        <WorkPheloAiPage />
      </main>
    </AppBackground>
  );
}
