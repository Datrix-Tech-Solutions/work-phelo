'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { OwnLeaveBalanceCard } from './OwnLeaveBalanceCard';
import { ChevronLeft, SendHorizontal, Trash2 } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  aiErrorMessage,
  useAiConversation,
  useAiConversationList,
  useAiEligibility,
  useCreateAiConversation,
  useDeleteAiConversation,
  useSendAiQuestion,
} from '@/hooks/useAiConversations';
import { previewReviewedIntent } from '@/lib/ai/reviewedIntent';
import { cardClass, cn } from '@/lib/utils';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function ErrorLine({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 text-xs text-red-600">
      <span>{aiErrorMessage(error)}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 font-semibold underline">
          Retry
        </button>
      )}
    </div>
  );
}

function ConversationList({
  activeId,
  onOpen,
  onNew,
  readOnly,
}: {
  activeId: string | null;
  onOpen: (id: string) => void;
  /** Replaces creating a conversation straight away. */
  onNew?: () => void;
  readOnly: boolean;
}) {
  const list = useAiConversationList();
  const create = useCreateAiConversation();
  const conversations = list.data?.pages.flatMap((p) => p.items) ?? [];

  const startNew = () => create.mutate(undefined, { onSuccess: (c) => onOpen(c.id) });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 p-4 pb-2">
        <Button
          size="sm"
          onClick={onNew ?? startNew}
          disabled={readOnly}
          isLoading={create.isPending}
          loadingText="Starting..."
        >
          New conversation
        </Button>
        {create.isError && <ErrorLine error={create.error} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isLoading ? (
          <p role="status" className="p-4 text-sm text-gray-500">
            Loading conversations…
          </p>
        ) : conversations.length === 0 && !list.isError ? (
          <p className="p-4 text-sm text-gray-500">No conversations yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <button
                  type="button"
                  onClick={() => onOpen(conversation.id)}
                  aria-current={conversation.id === activeId || undefined}
                  className={cn(
                    'flex w-full flex-col px-4 py-3 text-left hover:bg-gray-50',
                    conversation.id === activeId && 'bg-gray-100',
                  )}
                >
                  <span className="text-sm font-semibold text-gray-900">
                    Conversation · {formatDate(conversation.createdAt)}
                  </span>
                  <span className="text-xs text-gray-500">
                    Expires {formatDate(conversation.expiresAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.isError && (
          <div className="px-4 py-3">
            <ErrorLine error={list.error} onRetry={() => void list.refetch()} />
          </div>
        )}
        {list.hasNextPage && (
          <button
            type="button"
            onClick={() => void list.fetchNextPage()}
            disabled={list.isFetchingNextPage}
            className="w-full py-2 text-xs font-semibold text-gray-500 hover:text-gray-900"
          >
            {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        )}
      </div>
    </div>
  );
}

function Bubble({ mine, children }: { mine: boolean; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        'max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm',
        mine
          ? 'self-end bg-(--module-btn-bg,var(--color-brand)) text-white'
          : 'self-start bg-gray-100 text-gray-800',
      )}
    >
      {children}
    </p>
  );
}

function Composer({
  draft,
  onDraftChange,
  canSend,
  onSend,
  previousQuestion,
}: {
  draft: string;
  onDraftChange: (draft: string) => void;
  canSend: boolean;
  onSend: (content: string) => void;
  previousQuestion?: string;
}) {
  const eligibility = useAiEligibility().data;
  const pilot = eligibility?.livePilot;
  const activeTopic = pilot?.topics?.find(
    ({ question, followUps }) =>
      question === previousQuestion ||
      (previousQuestion !== undefined && followUps.includes(previousQuestion)),
  );
  const followUps = activeTopic?.followUps ?? [];
  const suggestions = [
    ...followUps.map((question) => ({
      value: question,
      label: question,
      sublabel: activeTopic?.label,
    })),
    ...(pilot?.questions ?? eligibility?.demo?.questions ?? []).map((question) => ({
      value: question,
      label: question,
      sublabel: pilot?.topics?.find((topic) => topic.question === question)?.label,
    })),
  ];
  const preview = pilot && previewReviewedIntent(draft, pilot);
  const question = preview?.status === 'matched' ? preview.question : undefined;
  const recognized = suggestions.some(({ value }) => value === question);
  const hasDraft = !!draft.trim();
  const unsupported = !!pilot && hasDraft && !recognized;
  const submit = () => {
    if (hasDraft && !unsupported && canSend) onSend(pilot ? draft : draft.trim());
  };

  return (
    <div className="mx-auto w-full max-w-3xl shrink-0">
      <div className="shrink-0 border-t border-gray-100 px-2 pt-2">
        <SearchSelect
          placeholder={followUps.length ? 'Follow-up or switch topic' : 'Suggested questions'}
          options={suggestions}
          // Picking one only fills the box below, so it can be read or edited before sending.
          value=""
          onChange={onDraftChange}
        />
        {pilot && (
          <p aria-live="polite" className="px-1 pt-1 text-xs text-gray-600">
            {preview?.status === 'ambiguous'
              ? 'This wording matches more than one question. Choose a suggestion.'
              : unsupported && question
                ? 'That follow-up needs its own topic. Choose a starter question or an available follow-up.'
                : unsupported
                  ? 'This wording is unsupported. Choose a suggestion. Chat cannot look up private records or take actions.'
                  : question
                    ? 'Matches approved guidance: ' + question
                    : activeTopic
                      ? activeTopic.label + ' guidance · Switch topics with a starter question.'
                      : 'Choose a product guidance question. Chat cannot look up tenant records.'}
          </p>
        )}
      </div>

      <form
        className="shrink-0 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="rounded-xl border border-gray-200 p-2 transition focus-within:border-(--module-btn-bg,var(--color-brand)) focus-within:ring-2 focus-within:ring-(--module-btn-bg,var(--color-brand))/20">
          <textarea
            rows={2}
            maxLength={2000}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends and Shift+Enter breaks the line, unless a word is still being composed.
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
            aria-label="Message"
            placeholder={
              pilot ? 'Type a supported question or choose a suggestion' : 'Type a message'
            }
            className="block w-full resize-none bg-transparent px-1 text-sm text-gray-900 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!canSend || !draft.trim() || unsupported}
              aria-label="Send message"
              className="rounded-lg p-1.5 text-(--module-btn-bg,var(--color-brand)) transition hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <SendHorizontal className="h-5 w-5" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function ConversationView({
  id,
  isPage,
  firstQuestion,
  onFirstQuestionSent,
  onBack,
  readOnly,
}: {
  id: string;
  isPage: boolean;
  /** Typed before the conversation existed, so it is sent as soon as this opens. */
  firstQuestion: string | null;
  onFirstQuestionSent: () => void;
  onBack: () => void;
  readOnly: boolean;
}) {
  const conversation = useAiConversation(id);
  const send = useSendAiQuestion(id);
  const remove = useDeleteAiConversation();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [draft, setDraft] = useState('');
  // How many messages there were when the last one was sent, to know when it has been saved.
  const [countAtSend, setCountAtSend] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  // Pages can split a question from its reply, so merge them by id and order by sequence.
  const messages = [
    ...new Map(
      conversation.data?.pages.flatMap((p) => p.messages.items).map((m) => [m.id, m]),
    ).values(),
  ].sort((a, b) => a.sequence - b.sequence);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length, send.isPending]);

  const { mutate } = send;
  useEffect(() => {
    if (!firstQuestion || readOnly) return;
    // Deferred, so that React's double run of effects in development sends it only once.
    const timer = setTimeout(() => {
      onFirstQuestionSent();
      mutate(firstQuestion);
    });
    return () => clearTimeout(timer);
  }, [firstQuestion, onFirstQuestionSent, mutate, readOnly]);

  const lastReply = messages.at(-1);
  const lastQuestion = messages.at(-2);
  const previousQuestion =
    !conversation.hasNextPage &&
    lastReply?.role === 'ASSISTANT' &&
    lastQuestion?.role === 'USER' &&
    lastQuestion.sequence + 1 === lastReply.sequence
      ? lastQuestion.content
      : undefined;
  const canSend = !readOnly && !send.isPending && conversation.isSuccess;
  const ask = (content: string) => {
    if (!content || !canSend) return false;
    setCountAtSend(messages.length);
    send.mutate(content);
    return true;
  };
  const sendDraft = (content: string) => {
    if (ask(content)) setDraft('');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-gray-100 px-2 py-1.5">
        <button
          type="button"
          onClick={onBack}
          className={cn(
            'flex items-center text-xs font-semibold text-gray-600 hover:text-gray-900',
            isPage && 'md:hidden',
          )}
        >
          <ChevronLeft className="h-4 w-4" />
          Conversations
        </button>
        {confirmingDelete ? (
          <span className="ml-auto flex items-center gap-2">
            <Button size="xs" variant="secondary" onClick={() => setConfirmingDelete(false)}>
              Cancel
            </Button>
            <Button
              size="xs"
              variant="danger"
              isLoading={remove.isPending}
              loadingText="Deleting..."
              onClick={() => remove.mutate(id, { onSuccess: onBack })}
            >
              Delete
            </Button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            aria-label="Delete conversation"
            className="ml-auto p-1 text-gray-400 hover:text-red-600"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 p-3" aria-live="polite">
          {remove.isError && <ErrorLine error={remove.error} />}
          {conversation.isLoading && (
            <p role="status" className="text-sm text-gray-500">
              Loading messages…
            </p>
          )}
          {conversation.isSuccess && messages.length === 0 && !send.isPending && (
            <p className="text-sm text-gray-500">Type a message to start.</p>
          )}
          {messages.map((message) => (
            <Bubble key={message.id} mine={message.role === 'USER'}>
              {message.content}
            </Bubble>
          ))}
          {(send.isPending || send.isError) && messages.length <= countAtSend && (
            <Bubble mine>{send.variables}</Bubble>
          )}
          {send.isPending && (
            <p role="status" className="text-xs text-gray-400">
              Replying…
            </p>
          )}
          {conversation.isError && (
            <ErrorLine error={conversation.error} onRetry={() => void conversation.refetch()} />
          )}
          {send.isError && (
            <ErrorLine
              error={send.error}
              onRetry={readOnly ? undefined : () => send.mutate(send.variables)}
            />
          )}
          <div ref={endRef} />
        </div>
      </div>

      {readOnly ? (
        <p role="status" className="p-3 text-sm text-gray-600">
          No AI budget is currently available for this workspace. Saved chats are still available.
        </p>
      ) : (
        <Composer
          draft={draft}
          onDraftChange={setDraft}
          canSend={canSend}
          onSend={sendDraft}
          previousQuestion={previousQuestion}
        />
      )}
    </div>
  );
}

function NewConversation({
  onStarted,
  onBack,
}: {
  onStarted: (id: string, question: string) => void;
  onBack: () => void;
}) {
  const create = useCreateAiConversation();
  const [draft, setDraft] = useState('');

  const start = (question: string) => {
    if (!question || create.isPending) return;
    create.mutate(undefined, { onSuccess: (c) => onStarted(c.id, question) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center self-start p-2 text-xs font-semibold text-gray-600 hover:text-gray-900 md:hidden"
      >
        <ChevronLeft className="h-4 w-4" />
        Conversations
      </button>
      <div className="flex flex-1 flex-col justify-center gap-3 py-4">
        <p className="text-center text-lg font-semibold text-gray-900">Start a new conversation</p>
        {create.isError && (
          <div className="mx-auto">
            <ErrorLine error={create.error} />
          </div>
        )}
        <Composer
          draft={draft}
          onDraftChange={setDraft}
          canSend={!create.isPending}
          onSend={start}
        />
      </div>
    </div>
  );
}

/** Opened from the history list to write a conversation that does not exist yet. */
const NEW = 'new';

export function AssistantChat({
  isPage = false,
  openId,
  onOpenChange: setOpenId,
}: {
  isPage?: boolean;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
}) {
  const path = usePathname();
  const [firstQuestion, setFirstQuestion] = useState<string | null>(null);
  const clearFirstQuestion = useCallback(() => setFirstQuestion(null), []);
  const eligibility = useAiEligibility();
  const status = eligibility.data?.livePilotStatus;
  const budgetExhausted = status === 'budget_exhausted';
  const available =
    eligibility.data?.inferenceAvailable === true || eligibility.data?.demo?.configured === true;

  if (eligibility.isPending)
    return (
      <p role="status" className="p-4 text-sm text-gray-500">
        Checking your Workphelo AI access…
      </p>
    );
  if (eligibility.isError || (!available && !budgetExhausted)) {
    const message =
      status === 'not_enrolled'
        ? 'AI is not enabled for this workspace.'
        : status === 'not_permitted'
          ? 'Your account does not have access to the WorkPhelo AI assistant.'
          : status === 'temporarily_disabled'
            ? 'The WorkPhelo AI assistant is temporarily unavailable for this workspace.'
            : 'The WorkPhelo AI assistant is unavailable for this account.';
    return (
      <p role="status" className="p-4 text-sm text-gray-500">
        {message}
      </p>
    );
  }

  const conversationId = openId === NEW ? null : openId;
  const open = (id: string) => {
    setFirstQuestion(null);
    setOpenId(id);
  };

  // The pop-up shows the list or a chat. The page shows both side by side.
  return (
    <div className={cn('flex min-h-0 flex-1', isPage && 'gap-3 p-3')}>
      <div
        className={cn(
          'min-h-0 flex-col',
          isPage
            ? cardClass(cn('w-full overflow-hidden md:flex md:w-72', openId ? 'hidden' : 'flex'))
            : conversationId
              ? 'hidden'
              : 'flex flex-1',
        )}
      >
        {process.env.NODE_ENV !== 'production' &&
          process.env.NEXT_PUBLIC_OWN_LEAVE_PROTOTYPE_ENABLED === 'true' &&
          !openId && <OwnLeaveBalanceCard key={path} />}
        {budgetExhausted && !conversationId && (
          <p role="status" className="px-4 pt-3 text-sm text-gray-600">
            No AI budget is currently available for this workspace.
          </p>
        )}
        <ConversationList
          activeId={conversationId}
          onOpen={open}
          onNew={isPage ? () => setOpenId(NEW) : undefined}
          readOnly={budgetExhausted}
        />
      </div>
      <div
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col',
          isPage
            ? cardClass(cn('overflow-hidden md:flex', openId ? 'flex' : 'hidden'))
            : conversationId
              ? 'flex'
              : 'hidden',
        )}
      >
        {conversationId ? (
          <ConversationView
            key={conversationId}
            id={conversationId}
            isPage={isPage}
            firstQuestion={firstQuestion}
            readOnly={budgetExhausted}
            onFirstQuestionSent={clearFirstQuestion}
            onBack={() => setOpenId(null)}
          />
        ) : budgetExhausted ? (
          <p role="status" className="p-3 text-sm text-gray-600">
            No AI budget is currently available for this workspace. Open an existing conversation to
            read it.
          </p>
        ) : (
          <NewConversation
            onStarted={(id, question) => {
              setFirstQuestion(question);
              setOpenId(id);
            }}
            onBack={() => setOpenId(null)}
          />
        )}
      </div>
    </div>
  );
}
