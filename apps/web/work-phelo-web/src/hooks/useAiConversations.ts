import { useEffect } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aiConversations } from '@/lib/ai/conversations';
import { useAuthStore } from '@/store/auth.store';

/** Conversations are private to one user, so the cache is keyed by who is signed in. */
function useOwner() {
  const user = useAuthStore((s) => s.user);
  return user ? `${user.tenantId}:${user.id}` : '';
}

const keys = {
  eligibility: (owner: string) => ['ai', owner, 'eligibility'] as const,
  list: (owner: string) => ['ai', owner, 'conversations'] as const,
  detail: (owner: string, id: string) => ['ai', owner, 'conversation', id] as const,
};

const statusOf = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status;

/** These answers are final. Anything else may have been saved, so a retry reuses its key. */
const FINAL_STATUSES = [400, 401, 403, 404, 409, 413, 415];

const pendingKeys = new Map<string, string>();

async function withIdempotencyKey<T>(action: string, run: (key: string) => Promise<T>) {
  const key = pendingKeys.get(action) ?? crypto.randomUUID();
  pendingKeys.set(action, key);
  try {
    const result = await run(key);
    pendingKeys.delete(action);
    return result;
  } catch (error) {
    if (FINAL_STATUSES.includes(statusOf(error) ?? 0)) pendingKeys.delete(action);
    throw error;
  }
}

export function aiErrorMessage(error: unknown): string {
  switch (statusOf(error)) {
    case 400:
      return 'Choose a suggested question for the current topic, or start another topic.';
    case 401:
      return 'Please sign in again.';
    case 403:
      return 'Your account does not have access to the Workphelo AI assistant.';
    case 404:
      return 'This conversation is no longer available.';
    case 409:
      return 'This could not be saved. You may have reached the conversation limit.';
    case 429:
      return 'Too many requests. Wait a minute, then try again.';
    case 503:
      return 'The assistant is unavailable right now.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

export function useAiEligibility() {
  const owner = useOwner();
  return useQuery({
    queryKey: keys.eligibility(owner),
    queryFn: () => aiConversations.eligibility(),
    enabled: !!owner,
    retry: false,
  });
}

export function useAiConversationList() {
  const owner = useOwner();
  return useInfiniteQuery({
    queryKey: keys.list(owner),
    queryFn: ({ pageParam }) => aiConversations.list(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!owner,
  });
}

/** Messages page oldest first, so every page is read to reach the newest reply. */
export function useAiConversation(id: string) {
  const owner = useOwner();
  const query = useInfiniteQuery({
    queryKey: keys.detail(owner, id),
    queryFn: ({ pageParam }) => aiConversations.detail(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.messages.nextCursor ?? undefined,
    enabled: !!owner,
  });

  const { hasNextPage, isFetching, isError, fetchNextPage } = query;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  return query;
}

export function useCreateAiConversation() {
  const owner = useOwner();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => withIdempotencyKey(`create:${owner}`, (key) => aiConversations.create(key)),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list(owner) }),
  });
}

export function useSendAiQuestion(id: string) {
  const owner = useOwner();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) =>
      withIdempotencyKey(`send:${owner}:${id}:${content}`, (key) =>
        aiConversations.send(id, content, key),
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.eligibility(owner) }),
    // Returned so the question stays on screen until the saved messages have arrived.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.detail(owner, id) }),
        qc.invalidateQueries({ queryKey: keys.list(owner) }),
      ]),
  });
}

export function useDeleteAiConversation() {
  const owner = useOwner();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await aiConversations.remove(id);
      } catch (error) {
        // Already gone is what was asked for.
        if (statusOf(error) !== 404) throw error;
      }
    },
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: keys.detail(owner, id) });
      return qc.invalidateQueries({ queryKey: keys.list(owner) });
    },
  });
}
