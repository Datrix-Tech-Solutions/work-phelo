'use client';

import { Suspense } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { MessageSquare, Minimize2, X } from 'lucide-react';
import { AssistantChat } from '@/components/molecules/shared/AssistantChat';
import { AI_HEADER_BG, AI_HEADER_BUTTON } from '@/components/molecules/shared/aiHeader';
import { AI_PAGE_SEGMENT } from '@/lib/ai/pagePath';
import { cn } from '@/lib/utils';
import { useAiPanelStore } from '@/store/aiPanel.store';

/** The open chat is kept in the address, so Back, refresh and bookmarks return to it. */
function PageChat() {
  const router = useRouter();
  const pathname = usePathname();
  const openId = useSearchParams().get('c');

  /** Back to the page this was opened from, or the module's own if it was reached directly. */
  const leave = (keepChat: boolean) => {
    const { returnTo } = useAiPanelStore.getState();
    const [, tenant, ...rest] = pathname.split('/');
    const parent = rest.filter((part) => part !== AI_PAGE_SEGMENT);
    // 'new' is a chat not yet written, which the pop-up has no screen for.
    const chatId = keepChat && openId !== 'new' ? openId : null;
    useAiPanelStore.setState({ isOpen: keepChat, chatId });
    router.push(returnTo ?? `/${[tenant, ...(parent.length ? parent : ['hr'])].join('/')}`);
  };

  return (
    <>
      <div
        className={cn(
          'mx-3 mt-3 flex shrink-0 items-center gap-2 rounded-xl px-4 py-2',
          AI_HEADER_BG,
        )}
      >
        <MessageSquare className="h-5 w-5" />
        <h1 className="mr-auto text-sm font-semibold">WorkPhelo AI</h1>
        <button
          type="button"
          onClick={() => leave(true)}
          aria-label="Collapse to pop-up"
          className={AI_HEADER_BUTTON}
        >
          <Minimize2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => leave(false)}
          aria-label="Close chat"
          className={AI_HEADER_BUTTON}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <AssistantChat
        isPage
        openId={openId}
        onOpenChange={(id) =>
          router.push(id ? `${pathname}?c=${encodeURIComponent(id)}` : pathname)
        }
      />
    </>
  );
}

export function WorkPheloAiPage() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <Suspense>
        <PageChat />
      </Suspense>
    </div>
  );
}
