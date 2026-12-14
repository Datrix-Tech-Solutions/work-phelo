import { createHash } from 'node:crypto';
import { lookupPublishedGuidance } from '../guidance/guidance-lookup';
import type { AuthorizedGuidance } from './approved-guidance-input';
import {
  CONTEXTUAL_GUIDANCE_VERSION,
  contextualFollowUps,
  contextualStarters,
  guidanceTopics,
} from './dev-contextual-guidance';
import { PRODUCT_GUIDANCE_CATALOG } from './demo-guidance';
import { serializeOpenAiResponsesBody } from './openai-responses.adapter';

const purpose = 'external-product-guidance';
const legacy = {
  catalogVersion: 'workphelo-product-guidance-v1',
  entryId: 'getting-started',
  contentSha256: '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163',
  envelopeSha256: 'e859923981276cf5036d572fed298f2d706faa9713bb88d41d9213ed65067aec',
} as const;

const reviewed = [
  {
    catalogVersion: 'workphelo-in-app-guidance-v3',
    entryId: 'employee-records-and-access',
    contentSha256: '0c6b7cec2c5bea6ff2b8fe0bb5f547613bda318a47e03061ee06da6cd5c39b8d',
    envelopeSha256: 'd1a8261231889b99eed2257ae3c25ff359695bf897e533dd52c6488f0f02295b',
  },
  {
    catalogVersion: 'workphelo-in-app-guidance-v3',
    entryId: 'reset-workspace-password',
    contentSha256: 'c578fcf2797caccc8bd7d4761443f3d1ddce8fee4da1640f0114b7909f5542c1',
    envelopeSha256: 'ce918fad4b2e819e82025aab1b81845e1924bdfe82e696e68ce4aca2698aae45',
  },
  {
    catalogVersion: 'workphelo-in-app-guidance-v3',
    entryId: 'hr-request-leave',
    contentSha256: 'afa90899e29c93ff5bd5c4a03f0c7f21abd4078b9b646f2de56f597e0096e4ae',
    envelopeSha256: '2a9ea84ad2119d40092bc8294c7c443e224f5e830dbb49a23e9cae8347b0fe40',
  },
] as const;

export const DEV_LIVE_MAX_OUTPUT_TOKENS = 128;

type ReviewedPin = Readonly<{
  catalogVersion: string;
  entryId: string;
  contentSha256: string;
  envelopeSha256: string;
}>;
type ResolvedGuidance = Readonly<
  Omit<AuthorizedGuidance, 'expiresAtMs'> & { envelopeSha256: string }
>;

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

function bindGuidance(
  { catalogVersion, entryId, contentSha256, envelopeSha256 }: ReviewedPin,
  { question, answer }: ResolvedGuidance['input'],
): ResolvedGuidance | undefined {
  const input = Object.freeze({ question, answer });
  const tuple = JSON.stringify([
    'workphelo.product-guidance.approval.v1',
    catalogVersion,
    entryId,
    question,
    answer,
    purpose,
  ]);
  if (
    sha256(tuple) !== contentSha256 ||
    sha256(serializeOpenAiResponsesBody(input, DEV_LIVE_MAX_OUTPUT_TOKENS, true)) !== envelopeSha256
  )
    return undefined;

  return Object.freeze({
    binding: Object.freeze({ catalogVersion, entryId, purpose, contentSha256 }),
    envelopeSha256,
    input,
  });
}

/** Only reviewed bytes can become a suggestion or an outgoing request. */
export function listDevLiveGuidance(): readonly ResolvedGuidance[] {
  const candidates: ResolvedGuidance[] = [];
  const { version, entries } = PRODUCT_GUIDANCE_CATALOG;
  const original = entries.filter(({ id }) => id === legacy.entryId);
  if (version === legacy.catalogVersion && original.length === 1) {
    const [entry] = original;
    if (entries.filter(({ question }) => question === entry.question).length === 1) {
      const guidance = bindGuidance(legacy, entry);
      if (guidance) candidates.push(guidance);
    }
  }
  for (const pin of reviewed) {
    const published = lookupPublishedGuidance({ by: 'id', value: pin.entryId });
    if (
      published.status !== 'matched' ||
      published.source.id !== pin.entryId ||
      published.source.releaseVersion !== pin.catalogVersion
    )
      continue;
    const guidance = bindGuidance(pin, {
      question: published.source.question,
      answer: published.answer,
    });
    if (guidance) candidates.push(guidance);
  }
  for (const entry of contextualStarters) {
    if (entry.status !== 'reviewed' || !entry.catalogVersion) continue;
    const guidance = bindGuidance(
      { ...entry, entryId: entry.id, catalogVersion: entry.catalogVersion },
      entry,
    );
    if (guidance) candidates.push(guidance);
  }
  for (const entry of contextualFollowUps) {
    if (
      entry.status !== 'reviewed' ||
      !candidates.some(({ binding }) => binding.entryId === entry.topic)
    )
      continue;
    const guidance = bindGuidance(
      {
        ...entry,
        entryId: entry.id,
        catalogVersion: entry.catalogVersion ?? CONTEXTUAL_GUIDANCE_VERSION,
      },
      entry,
    );
    if (guidance) candidates.push(guidance);
  }
  return candidates.filter(
    ({ binding, input }) =>
      candidates.filter(
        (candidate) =>
          candidate.binding.entryId === binding.entryId ||
          candidate.input.question === input.question,
      ).length === 1,
  );
}

/** The live DEV policy can narrow this allowlist, but cannot add or edit content. */
export function resolveDevLiveGuidance(submittedQuestion: string): ResolvedGuidance | undefined {
  return listDevLiveGuidance().find(({ input }) => input.question === submittedQuestion);
}

type QuestionAlias = Readonly<{ text: string; entryId: string }>;

const reviewedDevAliases: readonly QuestionAlias[] = [
  { text: 'Where should I start with WorkPhelo?', entryId: 'getting-started' },
  { text: 'Show me how to request leave.', entryId: 'hr-request-leave' },
  { text: 'How do I record my working hours?', entryId: 'hr-log-own-timesheet' },
  { text: 'Where do I clock in and out?', entryId: 'hr-clock-in-and-out' },
  { text: 'How can I view my attendance history?', entryId: 'hr-view-own-attendance-history' },
  { text: 'Where do I set up the chart of accounts?', entryId: 'accounting-set-up-chart' },
  { text: 'Where do I create an invoice?', entryId: 'accounting-create-customer-invoice' },
  { text: 'Where do I enter a supplier bill?', entryId: 'accounting-create-supplier-bill' },
  { text: 'I want to request some leave. How do I do it?', entryId: 'hr-request-leave' },
  { text: 'Where can I create an invoice?', entryId: 'accounting-create-customer-invoice' },
  { text: 'Can you show me how to record my working hours?', entryId: 'hr-log-own-timesheet' },
  { text: 'Where can I enter a supplier bill?', entryId: 'accounting-create-supplier-bill' },
  { text: 'Where do I check my attendance history?', entryId: 'hr-view-own-attendance-history' },
  { text: 'How can I set up my chart of accounts?', entryId: 'accounting-set-up-chart' },
];

/** Bind exact reviewed phrases to existing pins. Conflicting declarations expose no alias. */
export function bindDevLiveAliases(
  catalog: readonly ResolvedGuidance[],
  aliases: readonly QuestionAlias[],
) {
  return aliases.flatMap(({ text, entryId }) => {
    if (
      !text ||
      text !== text.trim() ||
      Buffer.byteLength(text, 'utf8') > 160 ||
      Buffer.from(text, 'utf8').toString('utf8') !== text ||
      aliases.filter((alias) => alias.text === text).length !== 1 ||
      catalog.some(({ input }) => input.question === text)
    )
      return [];
    const targets = catalog.filter(({ binding }) => binding.entryId === entryId);
    return targets.length === 1 ? [{ text, guidance: targets[0] }] : [];
  });
}

export function listDevLiveQuestionAliases(catalog = listDevLiveGuidance()) {
  return bindDevLiveAliases(catalog, reviewedDevAliases);
}

/** Keep every word, internal punctuation mark, and digit. Match whole phrases only. */
export function normalizeDevQuestion(text: string): string | undefined {
  if (text.length > 256 || /[^\t -~]/.test(text)) return undefined;
  return (
    text
      .trim()
      .replace(/[ \t]+/g, ' ')
      .replace(/[.?]$/, '')
      .trimEnd()
      .toLowerCase() || undefined
  );
}

/** Raw user text is allowed only at ingress. The provider resolver remains canonical-only. */
export function resolveDevLiveSubmittedGuidance(
  submittedQuestion: string,
  catalog = listDevLiveGuidance(),
) {
  const phrases = [
    ...catalog.map((guidance) => ({ text: guidance.input.question, guidance })),
    ...listDevLiveQuestionAliases(catalog),
  ];
  const exact = phrases.find(({ text }) => text === submittedQuestion);
  if (exact) return exact.guidance;
  const key = normalizeDevQuestion(submittedQuestion);
  if (!key) return undefined;
  const matches = new Set(
    phrases
      .filter(({ text }) => normalizeDevQuestion(text) === key)
      .map(({ guidance }) => guidance),
  );
  if (matches.size === 1) return matches.values().next().value;
  return undefined;
}

export function followUpTopic(entryId: string): string | undefined {
  return contextualFollowUps.find(({ id }) => id === entryId)?.topic;
}

/** Roots explicitly switch topic. Follow-ups require the latest completed turn in that topic. */
export function allowsDevGuidanceTransition(entryId: string, priorQuestion?: string): boolean {
  const topic = followUpTopic(entryId);
  if (!topic) return guidanceTopics.some(({ id }) => id === entryId);
  const prior = priorQuestion && resolveDevLiveGuidance(priorQuestion);
  if (!prior) return false;
  return (followUpTopic(prior.binding.entryId) ?? prior.binding.entryId) === topic;
}
