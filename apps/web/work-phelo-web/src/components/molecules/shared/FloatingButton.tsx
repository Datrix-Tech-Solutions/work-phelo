'use client';

import { useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { AssistantChat } from '@/components/molecules/shared/AssistantChat';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type PanelTab = 'chat' | 'feedback';

const TABS = [
  { key: 'chat', label: 'Chat' },
  { key: 'feedback', label: 'Feedback' },
];

function FeedbackTab() {
  const [message, setMessage] = useState('');

  return (
    <div className="flex flex-col gap-3 p-4">
      <Input
        type="textarea"
        label="Your feedback"
        rows={5}
        value={message}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setMessage(e.target.value)}
        placeholder="Tell us what you think"
      />
      {/* Nothing receives feedback yet, so sending stays off until there is somewhere to send it. */}
      <Button size="sm" disabled>
        Send
      </Button>
    </div>
  );
}

export function FloatingButton() {
  const user = useAuthStore((s) => s.user);
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<PanelTab>('chat');

  if (!user) return null;

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-label="Chat and feedback"
          className={cn(
            'fixed bottom-20 right-4 z-40 flex max-h-[min(28rem,calc(100dvh-6rem))] w-80 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl',
            // The chat keeps one height, so the box doesn't jump as messages arrive.
            tab === 'chat' && 'h-112',
          )}
        >
          <TabBar
            tabs={TABS}
            activeTab={tab}
            onTabChange={(key) => setTab(key as PanelTab)}
            className="[--tab-first-pl:1rem]"
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {tab === 'feedback' ? <FeedbackTab /> : <AssistantChat />}
          </div>
        </div>
      )}
      <button
        type="button"
        aria-label={isOpen ? 'Close panel' : 'Open chat and feedback'}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-(--glass-border,rgba(255,255,255,0.55)) bg-(--module-btn-bg,var(--color-brand)) text-white shadow-lg transition hover:scale-110 hover:bg-(--module-btn-bg-hover,var(--color-brand-hover)) active:scale-95 focus:outline-none focus:ring-2 focus:ring-(--module-btn-bg,var(--color-brand)) focus:ring-offset-2"
      >
        {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
      </button>
    </>
  );
}
