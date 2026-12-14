// Shapes from apps/ai-service/INTERNAL_DEMO_HANDOFF.md.

export interface AiEligibility {
  eligible: boolean;
  inferenceAvailable: boolean;
  livePilotStatus?:
    | 'not_enrolled'
    | 'not_permitted'
    | 'temporarily_disabled'
    | 'budget_exhausted'
    | 'available';
  livePilot?: {
    questions: string[];
    normalization?: 'ascii-v1';
    aliases?: { text: string; question: string }[];
    topics?: { id: string; label: string; question: string; followUps: string[] }[];
  };
  /** Only present when the back-end has the scripted demo switched on. */
  demo?: {
    configured: boolean;
    mode: 'scripted-demo';
    disclaimer: string;
    questions: string[];
  };
}

export interface AiPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface AiConversation {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export type AiCreatedConversation = Omit<AiConversation, 'updatedAt'>;

export interface AiMessage {
  id: string;
  conversationId: string;
  sequence: number;
  role: 'USER' | 'DEMO_ASSISTANT' | 'ASSISTANT';
  createdAt: string;
  content: string;
}

export interface AiConversationDetail {
  conversation: AiConversation;
  messages: AiPage<AiMessage>;
}

export type AiDemoTurn = Omit<AiMessage, 'content'> & {
  role: 'USER';
  demo: {
    mode: 'scripted-demo';
    synthetic: true;
    reply: AiMessage & { role: 'DEMO_ASSISTANT' };
  };
};

export type AiSubmittedTurn = Omit<AiMessage, 'content'> & { role: 'USER' };
