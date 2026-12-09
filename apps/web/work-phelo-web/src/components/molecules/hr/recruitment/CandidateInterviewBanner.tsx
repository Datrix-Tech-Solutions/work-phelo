'use client';

import { Avatar } from '@/components/atoms/Avatar';
import {
  ProfileBannerTabs,
  type ProfileBannerTab,
} from '@/components/molecules/hr/employees/ProfileBannerTabs';

interface Props {
  name: string;
  vacancyTitle: string | null;
  color?: string | null;
  tabs: ProfileBannerTab[];
  activeTab: string;
  onTabChange: (key: string) => void;
}

/** The candidate banner for the interviews pages: name, job opening and tabs, no stage actions. */
export function CandidateInterviewBanner({
  name,
  vacancyTitle,
  color,
  tabs,
  activeTab,
  onTabChange,
}: Props) {
  return (
    <div
      className="relative w-full rounded-card rounded-t-none bg-brand"
      style={color ? { background: color } : undefined}
    >
      <div className="relative flex items-end gap-4 px-5 pt-13 pb-3 sm:px-6 sm:pt-17 lg:pt-20">
        <div className="relative w-36 shrink-0 self-stretch">
          <div className="absolute left-0 bottom-0 z-10 translate-y-7">
            <Avatar name={name} size={144} shape="rounded" className="ring-2 ring-white/20" />
          </div>
        </div>

        <div className="flex-1 min-w-0 self-stretch flex flex-col">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white truncate">{name}</h1>
            {vacancyTitle && (
              <span className="text-xs text-white/80">Applied for {vacancyTitle}</span>
            )}
          </div>
          <ProfileBannerTabs
            className="mt-auto translate-y-3 pt-2"
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={onTabChange}
            accentColor={color}
            maxInline={4}
          />
        </div>
      </div>
    </div>
  );
}
