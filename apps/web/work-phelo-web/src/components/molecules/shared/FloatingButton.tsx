'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Maximize2, MessageSquare, MessageSquareText, X } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { AI_HEADER_BG, AI_HEADER_BUTTON } from '@/components/molecules/shared/aiHeader';
import { AssistantChat } from '@/components/molecules/shared/AssistantChat';
import { useAccountingAccess } from '@/hooks/accounting/useAccountingAccess';
import { AI_PAGE_SEGMENT, aiPagePath } from '@/lib/ai/pagePath';
import { MARKETING_PERMISSION_PREFIX } from '@/lib/marketingAccess';
import { cn } from '@/lib/utils';
import { useAiPanelStore } from '@/store/aiPanel.store';
import { useAuthStore } from '@/store/auth.store';

type PanelTab = 'chat' | 'feedback';

const TABS: { key: PanelTab; label: string; icon: typeof MessageSquare }[] = [
  { key: 'chat', label: 'Chat', icon: MessageSquare },
  { key: 'feedback', label: 'Feedback', icon: MessageSquareText },
];

function PanelHeader({
  tab,
  onChange,
  onExpand,
}: {
  tab: PanelTab;
  onChange: (tab: PanelTab) => void;
  /** Absent where there is no page to expand to. */
  onExpand?: () => void;
}) {
  return (
    <div className={cn('flex shrink-0 items-center justify-between gap-3 px-3 py-3', AI_HEADER_BG)}>
      <div
        role="tablist"
        className="flex gap-1 rounded-full bg-black/15 p-1 ring-1 ring-inset ring-white/20"
      >
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={key === tab}
            onClick={() => onChange(key)}
            className={cn(
              'flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors',
              key === tab
                ? 'bg-white text-(--module-btn-bg,var(--color-brand)) shadow-sm'
                : 'text-white/80 hover:bg-white/10 hover:text-white',
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>
      {tab === 'chat' && onExpand && (
        <button
          type="button"
          onClick={onExpand}
          aria-label="Open full page"
          className={AI_HEADER_BUTTON}
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function FeedbackTab() {
  const [message, setMessage] = useState('');

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      {/* Input has two wrappers of its own, which are stretched so the text box fills the tab. */}
      <div className="flex flex-1 flex-col [&>div]:flex-1 [&>div>div]:flex-1 [&_textarea]:h-full">
        <Input
          type="textarea"
          label="Your feedback"
          rows={5}
          value={message}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setMessage(e.target.value)}
          placeholder="Tell us what you think"
        />
      </div>
      {/* Nothing receives feedback yet, so sending stays off until there is somewhere to send it. */}
      <Button size="sm" disabled>
        Send
      </Button>
    </div>
  );
}

export function FloatingButton() {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const { isAccountant } = useAccountingAccess();
  const router = useRouter();
  const pathname = usePathname();
  const { isOpen, chatId } = useAiPanelStore();
  const [tab, setTab] = useState<PanelTab>('chat');

  // The page is the same chat at full size, so the pop-up has no place on it.
  if (!user || pathname.endsWith(`/${AI_PAGE_SEGMENT}`)) return null;

  const pagePath = aiPagePath(pathname, {
    accounting: isAccountant,
    marketing:
      user.role === 'SUPER_ADMIN' ||
      user.role === 'TENANT_ADMIN' ||
      permissions.some((permission) => permission.startsWith(MARKETING_PERMISSION_PREFIX)),
  });

  const close = () => useAiPanelStore.setState({ isOpen: false, chatId: null });

  const expand = pagePath
    ? () => {
        useAiPanelStore.setState({ returnTo: window.location.pathname + window.location.search });
        router.push(chatId ? `${pagePath}?c=${encodeURIComponent(chatId)}` : pagePath);
        close();
      }
    : undefined;

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-label="Chat and feedback"
          className="fixed bottom-20 right-4 z-40 flex h-176 max-h-[calc(100dvh-6rem)] w-100 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl"
        >
          <PanelHeader tab={tab} onChange={setTab} onExpand={expand} />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {tab === 'feedback' ? (
              <FeedbackTab />
            ) : (
              <AssistantChat
                openId={chatId}
                onOpenChange={(id) => useAiPanelStore.setState({ chatId: id })}
              />
            )}
          </div>
        </div>
      )}
      <button
        type="button"
        aria-label={isOpen ? 'Close panel' : 'Open chat and feedback'}
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : useAiPanelStore.setState({ isOpen: true }))}
        className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-(--glass-border,rgba(255,255,255,0.55)) bg-(--module-btn-bg,var(--color-brand)) text-white shadow-lg transition hover:scale-110 hover:bg-(--module-btn-bg-hover,var(--color-brand-hover)) active:scale-95 focus:outline-none focus:ring-2 focus:ring-(--module-btn-bg,var(--color-brand)) focus:ring-offset-2"
      >
        {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
      </button>
    </>
  );
}
