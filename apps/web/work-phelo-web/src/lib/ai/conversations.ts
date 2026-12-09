import { api } from '@/lib/api';
import { mockConversations } from '@/lib/ai/mockConversations';
import type {
  AiConversation,
  AiConversationDetail,
  AiCreatedConversation,
  AiSubmittedTurn,
  AiEligibility,
  AiPage,
} from '@/types/ai';

export interface AiConversationsClient {
  eligibility(): Promise<AiEligibility>;
  list(cursor?: string): Promise<AiPage<AiConversation>>;
  detail(id: string, cursor?: string): Promise<AiConversationDetail>;
  create(idempotencyKey: string): Promise<AiCreatedConversation>;
  send(id: string, content: string, idempotencyKey: string): Promise<AiSubmittedTurn>;
  remove(id: string): Promise<void>;
}

const keyHeader = (key: string) => ({ headers: { 'Idempotency-Key': key } });

// The back-end rejects any query parameter other than limit and cursor.
export const apiConversations: AiConversationsClient = {
  eligibility: () => api.get<AiEligibility>('/ai/eligibility').then((r) => r.data),
  list: (cursor) =>
    api
      .get<AiPage<AiConversation>>('/ai/conversations', { params: { limit: 20, cursor } })
      .then((r) => r.data),
  detail: (id, cursor) =>
    api
      .get<AiConversationDetail>(`/ai/conversations/${id}`, { params: { limit: 100, cursor } })
      .then((r) => r.data),
  create: (key) =>
    api.post<AiCreatedConversation>('/ai/conversations', {}, keyHeader(key)).then((r) => r.data),
  send: (id, content, key) =>
    api
      .post<AiSubmittedTurn>(`/ai/conversations/${id}/messages`, { content }, keyHeader(key))
      .then((r) => r.data),
  remove: (id) => api.delete(`/ai/conversations/${id}`).then(() => undefined),
};

// Use the authenticated client for hosted DEV and the local Compose upstream.
export const aiConversations: AiConversationsClient =
  process.env.NEXT_PUBLIC_API_URL === 'https://dev-api.workphelo.com/api/v1' ||
  process.env.NEXT_PUBLIC_API_URL === 'http://api-gateway:4000/api/v1'
    ? apiConversations
    : mockConversations;
