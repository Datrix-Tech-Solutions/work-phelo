'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Maximize2, MessageSquare, MessageSquareText, Minimize2, X } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { AssistantChat } from '@/components/molecules/shared/AssistantChat';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type PanelTab = 'chat' | 'feedback';

const TABS: { key: PanelTab; label: string; title: string; icon: typeof MessageSquare }[] = [
  { key: 'chat', label: 'Chat', title: 'Workphelo AI Assistant', icon: MessageSquare },
  { key: 'feedback', label: 'Feedback', title: 'Send us feedback', icon: MessageSquareText },
];

const HEADER_BG =
  'bg-linear-to-br from-(--module-btn-bg,var(--color-brand)) to-(--module-gradient-end,var(--color-brand-gradient-end)) text-white';
const HEADER_BUTTON =
  'flex h-8 w-8 items-center justify-center rounded-full bg-white/15 transition hover:bg-white/30';

function PanelHeader({
  tab,
  expanded,
  onChange,
  onExpandedChange,
  onClose,
}: {
  tab: PanelTab;
  expanded: boolean;
  onChange: (tab: PanelTab) => void;
  onExpandedChange: (expanded: boolean) => void;
  onClose: () => void;
}) {
  const active = TABS.find((t) => t.key === tab) ?? TABS[0];
  const ActiveIcon = active.icon;

  if (expanded) {
    return (
      <div
        className={cn('mx-3 mt-3 flex shrink-0 items-center gap-2 rounded-xl px-4 py-2', HEADER_BG)}
      >
        <ActiveIcon className="h-5 w-5" />
        <span className="mr-auto text-sm font-semibold">{active.title}</span>
        <button
          type="button"
          onClick={() => onExpandedChange(false)}
          aria-label="Exit full page"
          className={HEADER_BUTTON}
        >
          <Minimize2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={onClose} aria-label="Close chat" className={HEADER_BUTTON}>
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className={cn('flex shrink-0 items-center justify-between gap-3 px-3 py-3', HEADER_BG)}>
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
      {tab === 'chat' && (
        <button
          type="button"
          onClick={() => onExpandedChange(true)}
          aria-label="Open full page"
          className={HEADER_BUTTON}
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
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<PanelTab>('chat');
  const pathname = usePathname();
  // The page it was expanded on, so that picking something in a side menu goes there.
  const [expandedOn, setExpandedOn] = useState<string | null>(null);
  const isExpanded = expandedOn === pathname;
  if (expandedOn && !isExpanded) setExpandedOn(null);
  const setIsExpanded = (expanded: boolean) => setExpandedOn(expanded ? pathname : null);
  // Where the page's content sits, between the top bar and the side menus.
  const [area, setArea] = useState<Pick<DOMRect, 'top' | 'left' | 'width' | 'height'> | null>(null);

  const close = () => {
    setIsOpen(false);
    setIsExpanded(false);
  };

  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // A dropdown that is open takes Escape for itself.
      if (e.key === 'Escape' && !e.defaultPrevented) setExpandedOn(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  useEffect(() => {
    const main = isExpanded ? document.querySelector('main') : null;
    if (!main) return;
    const measure = () => {
      const { top, left, width, height } = main.getBoundingClientRect();
      setArea({ top, left, width, height });
    };
    // Reports once straight away, and again when a side menu opens or closes.
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    window.addEventListener('resize', measure);
    // The chat stands in for the page, so none of the page may show through it.
    main.style.visibility = 'hidden';
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      main.style.visibility = '';
    };
  }, [isExpanded, pathname]);

  if (!user) return null;

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-label="Chat and feedback"
          // Without a content area to sit in, full screen covers the window.
          style={isExpanded ? (area ?? undefined) : undefined}
          className={cn(
            'fixed flex flex-col overflow-hidden',
            isExpanded
              ? cn('z-10', !area && 'inset-0 bg-white')
              : 'bg-white bottom-20 right-4 z-40 h-176 max-h-[calc(100dvh-6rem)] w-100 max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-200 shadow-xl',
          )}
        >
          <PanelHeader
            tab={tab}
            expanded={isExpanded}
            onChange={setTab}
            onExpandedChange={setIsExpanded}
            onClose={close}
          />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {tab === 'feedback' ? <FeedbackTab /> : <AssistantChat expanded={isExpanded} />}
          </div>
        </div>
      )}
      {!isExpanded && (
        <button
          type="button"
          aria-label={isOpen ? 'Close panel' : 'Open chat and feedback'}
          aria-expanded={isOpen}
          onClick={() => (isOpen ? close() : setIsOpen(true))}
          className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-(--glass-border,rgba(255,255,255,0.55)) bg-(--module-btn-bg,var(--color-brand)) text-white shadow-lg transition hover:scale-110 hover:bg-(--module-btn-bg-hover,var(--color-brand-hover)) active:scale-95 focus:outline-none focus:ring-2 focus:ring-(--module-btn-bg,var(--color-brand)) focus:ring-offset-2"
        >
          {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
        </button>
      )}
    </>
  );
}
