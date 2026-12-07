// Stand-in for the AI conversation endpoints while no back-end has them switched on.
// Held in memory, so reloading the page clears it.
import type { AiConversationsClient } from '@/lib/ai/conversations';
import type { AiConversation, AiDemoTurn, AiMessage, AiPage } from '@/types/ai';

const DISCLAIMER = 'Scripted WorkPhelo demo. No LLM or live ERP data was used.';
const LIFETIME_MS = 720 * 60 * 60 * 1000;

const ANSWERS: Record<string, string> = {
  'What can this demo do?':
    'You can create a private conversation, choose a sample question, review encrypted history and delete the conversation. This demo cannot inspect or change business records.',
  'How do I get started with WorkPhelo?':
    'Sign in with your tenant account. Your administrator controls module access and permissions. Choose an enabled module from navigation; contact your administrator if access is unavailable.',
  'How are employee records different from user access?':
    'HR employee records and authenticated system accounts are separate. Creating an employee does not automatically grant system access. Authorized administrators explicitly manage access.',
  'Who can read my demo conversation?':
    'Conversation APIs are tenant-scoped and owner-only. Stored message content is encrypted. Expiry is fixed at 720 hours from conversation creation, and physical cleanup is separately controlled.',
};

const UNKNOWN_ANSWER = 'I can’t answer that yet.';

const conversations = new Map<string, AiConversation>();
const messages = new Map<string, AiMessage[]>();
const createdByKey = new Map<string, string>();
const turnsByKey = new Map<string, AiDemoTurn>();

const wait = () => new Promise((resolve) => setTimeout(resolve, 400));

/** Shaped like an axios error, so the UI handles it as it would the real one. */
const httpError = (status: number) => Object.assign(new Error(), { response: { status } });

function find(id: string) {
  const conversation = conversations.get(id);
  if (!conversation) throw httpError(404);
  return conversation;
}

function page<T>(rows: T[], limit: number, cursor?: string): AiPage<T> {
  const start = cursor ? Number(cursor) : 0;
  const end = start + limit;
  return { items: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null };
}

export const mockConversations: AiConversationsClient = {
  async eligibility() {
    return {
      eligible: true,
      inferenceAvailable: false,
      demo: {
        configured: true,
        mode: 'scripted-demo',
        disclaimer: DISCLAIMER,
        questions: Object.keys(ANSWERS),
      },
    };
  },

  async list(cursor) {
    await wait();
    // Newest first.
    return page([...conversations.values()].reverse(), 20, cursor);
  },

  async detail(id, cursor) {
    await wait();
    return { conversation: find(id), messages: page(messages.get(id) ?? [], 100, cursor) };
  },

  async create(key) {
    await wait();
    const existing = createdByKey.get(key);
    if (existing) return find(existing);

    const now = Date.now();
    const created = new Date(now).toISOString();
    const conversation: AiConversation = {
      id: crypto.randomUUID(),
      createdAt: created,
      updatedAt: created,
      expiresAt: new Date(now + LIFETIME_MS).toISOString(),
    };
    conversations.set(conversation.id, conversation);
    createdByKey.set(key, conversation.id);
    return conversation;
  },

  async send(id, content, key) {
    await wait();
    const conversation = find(id);
    const replayKey = `${id}:${key}`;
    const replay = turnsByKey.get(replayKey);
    if (replay) {
      const asked = messages.get(id)?.find((m) => m.id === replay.id)?.content;
      if (asked !== content) throw httpError(409);
      return replay;
    }

    const history = messages.get(id) ?? [];
    const createdAt = new Date().toISOString();
    const question = {
      id: crypto.randomUUID(),
      conversationId: id,
      sequence: history.length + 1,
      role: 'USER' as const,
      createdAt,
    };
    const reply = {
      id: crypto.randomUUID(),
      conversationId: id,
      sequence: history.length + 2,
      role: 'DEMO_ASSISTANT' as const,
      createdAt,
      // The real service rejects other text; this one answers it so typing can be tried out.
      content: `${DISCLAIMER} ${ANSWERS[content] ?? UNKNOWN_ANSWER}`,
    };
    messages.set(id, [...history, { ...question, content }, reply]);
    conversations.set(id, { ...conversation, updatedAt: createdAt });

    const turn: AiDemoTurn = {
      ...question,
      demo: { mode: 'scripted-demo', synthetic: true, reply },
    };
    turnsByKey.set(replayKey, turn);
    return turn;
  },

  async remove(id) {
    await wait();
    find(id);
    conversations.delete(id);
    messages.delete(id);
  },
};
