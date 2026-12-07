import { api } from '@/lib/api';
import { mockConversations } from '@/lib/ai/mockConversations';
import type {
  AiConversation,
  AiConversationDetail,
  AiCreatedConversation,
  AiDemoTurn,
  AiEligibility,
  AiPage,
} from '@/types/ai';

export interface AiConversationsClient {
  eligibility(): Promise<AiEligibility>;
  list(cursor?: string): Promise<AiPage<AiConversation>>;
  detail(id: string, cursor?: string): Promise<AiConversationDetail>;
  create(idempotencyKey: string): Promise<AiCreatedConversation>;
  send(id: string, content: string, idempotencyKey: string): Promise<AiDemoTurn>;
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
      .post<AiDemoTurn>(`/ai/conversations/${id}/messages`, { content }, keyHeader(key))
      .then((r) => r.data),
  remove: (id) => api.delete(`/ai/conversations/${id}`).then(() => undefined),
};

// The UI is being built first, so it runs on fake data. Change this to apiConversations to connect
// the back-end. Until then this must not be released: every user would see the fake chat.
export const aiConversations: AiConversationsClient = mockConversations;
