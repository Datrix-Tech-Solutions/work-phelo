import { createHash } from 'node:crypto';
import { matchesDevPilotEnvelope } from './dev-live-pilot.service';
import {
  allowsDevGuidanceTransition,
  followUpTopic,
  listDevLiveGuidance,
  resolveDevLiveGuidance,
} from './dev-live-guidance';
import * as publication from '../guidance/guidance-lookup';
import { contextualFollowUps, CONTEXTUAL_GUIDANCE_VERSION } from './dev-contextual-guidance';
import { serializeOpenAiResponsesBody } from './openai-responses.adapter';

describe('DEV live guidance allowlist', () => {
  const question = 'How do I get started with WorkPhelo?';
  const envelopeSha256 = 'e859923981276cf5036d572fed298f2d706faa9713bb88d41d9213ed65067aec';

  it('binds only the exact server-owned content and the original 813-byte wire body', () => {
    const guidance = resolveDevLiveGuidance(question)!;
    expect(guidance.binding).toEqual({
      catalogVersion: 'workphelo-product-guidance-v1',
      entryId: 'getting-started',
      purpose: 'external-product-guidance',
      contentSha256: '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163',
    });
    expect(guidance.input).toEqual({
      question,
      answer:
        'Sign in with your tenant account. Your administrator controls module access and permissions. Choose an enabled module from navigation; contact your administrator if access is unavailable.',
    });
    const body = serializeOpenAiResponsesBody(guidance.input, 128, true);
    expect(Buffer.byteLength(body, 'utf8')).toBe(813);
    expect(createHash('sha256').update(body).digest('hex')).toBe(envelopeSha256);
  });

  const added = [
    {
      id: 'employee-records-and-access',
      question: 'How are employee records different from user access?',
      bytes: 1049,
      envelope: 'd1a8261231889b99eed2257ae3c25ff359695bf897e533dd52c6488f0f02295b',
    },
    {
      id: 'reset-workspace-password',
      question: 'How do I reset my WorkPhelo password?',
      bytes: 1056,
      envelope: 'ce918fad4b2e819e82025aab1b81845e1924bdfe82e696e68ce4aca2698aae45',
    },
    {
      id: 'hr-request-leave',
      question: 'How do I request leave for myself?',
      bytes: 947,
      envelope: '2a9ea84ad2119d40092bc8294c7c443e224f5e830dbb49a23e9cae8347b0fe40',
    },
  ];

  it.each(added)('pins the published source and exact wire bytes for $id', (entry) => {
    const source = publication.lookupPublishedGuidance({ by: 'id', value: entry.id });
    expect(source).toMatchObject({
      status: 'matched',
      source: {
        id: entry.id,
        question: entry.question,
        releaseVersion: 'workphelo-in-app-guidance-v3',
      },
    });
    if (source.status !== 'matched') throw new Error('Missing fixture publication');
    const guidance = resolveDevLiveGuidance(entry.question)!;
    expect(guidance.binding).toMatchObject({
      entryId: entry.id,
      catalogVersion: source.source.releaseVersion,
      purpose: 'external-product-guidance',
    });
    const wire = serializeOpenAiResponsesBody(guidance.input, 128, true);
    expect(Buffer.byteLength(wire, 'utf8')).toBe(entry.bytes);
    expect(createHash('sha256').update(wire).digest('hex')).toBe(entry.envelope);
    const parsed = JSON.parse(wire) as { input: string };
    expect(parsed).toMatchObject({ store: false, tools: [], stream: false, background: false });
    expect(JSON.parse(parsed.input)).toEqual({
      question: entry.question,
      reference: source.answer,
    });
    expect(resolveDevLiveGuidance(entry.question.toLowerCase())).toBeUndefined();
    expect(resolveDevLiveGuidance(entry.question + ' ')).toBeUndefined();
  });

  it('keeps the original question first and refuses other published, draft and arbitrary questions', () => {
    expect(
      listDevLiveGuidance()
        .filter(({ binding }) => !followUpTopic(binding.entryId))
        .map(({ input }) => input.question),
    ).toEqual([question, ...added.map((entry) => entry.question)]);
    for (const input of [
      question + ' ',
      'How many leave days do I have left?',
      'Approve leave for employee Jane Doe',
      'Can I cancel my approved leave?',
      'What can this demo do?',
      'Tell me about my tenant',
      'Reset my password with a secret value',
    ])
      expect(resolveDevLiveGuidance(input)).toBeUndefined();
  });

  it('fails closed when the publication withdraws or edits reviewed content', () => {
    const { question } = added[0];
    const entry = publication.lookupPublishedGuidance({ by: 'question', value: question });
    if (entry.status !== 'matched') throw new Error('Missing fixture publication');
    const lookup = jest.spyOn(publication, 'lookupPublishedGuidance');
    try {
      lookup.mockReturnValue({ status: 'no_match' });
      expect(resolveDevLiveGuidance(question)).toBeUndefined();
      lookup.mockReturnValue({ ...entry, answer: entry.answer + ' Changed.' });
      expect(resolveDevLiveGuidance(question)).toBeUndefined();
      lookup.mockReturnValue({ ...entry, source: { ...entry.source, releaseVersion: 'v4' } });
      expect(resolveDevLiveGuidance(question)).toBeUndefined();
    } finally {
      lookup.mockRestore();
    }
  });

  it.each(contextualFollowUps)(
    'binds $id to only its reviewed topic and exact request',
    (entry) => {
      const guidance = resolveDevLiveGuidance(entry.question)!;
      const root = listDevLiveGuidance().find(({ binding }) => binding.entryId === entry.topic)!;
      const wire = serializeOpenAiResponsesBody(guidance.input, 128, true);
      expect(guidance.binding.catalogVersion).toBe(
        entry.catalogVersion ?? CONTEXTUAL_GUIDANCE_VERSION,
      );
      expect(createHash('sha256').update(wire).digest('hex')).toBe(entry.envelopeSha256);
      expect(guidance.input).toEqual({ question: entry.question, answer: entry.answer });
      expect(allowsDevGuidanceTransition(entry.id)).toBe(false);
      expect(allowsDevGuidanceTransition(entry.id, root.input.question)).toBe(true);
      expect(allowsDevGuidanceTransition(entry.id, entry.question)).toBe(true);
      for (const other of added.filter(({ id }) => id !== entry.topic))
        expect(allowsDevGuidanceTransition(entry.id, other.question)).toBe(false);
      expect(allowsDevGuidanceTransition(entry.id, 'Which one?')).toBe(false);
      expect(allowsDevGuidanceTransition('getting-started', entry.question)).toBe(true);
      const onlyFollowUp = { entryId: entry.id, envelopeSha256: entry.envelopeSha256 };
      const policy = {
        revision: 5,
        mode: 'persistent' as const,
        budgetMicros: 100000,
        principals: [],
        entries: [onlyFollowUp],
      };
      expect(matchesDevPilotEnvelope(policy, entry.question)).toBe(false);
      expect(
        matchesDevPilotEnvelope(
          {
            ...policy,
            entries: [onlyFollowUp, { entryId: entry.topic, envelopeSha256: root.envelopeSha256 }],
          },
          entry.question,
        ),
      ).toBe(true);
    },
  );

  it('requires configured allowlist membership and the exact digest', () => {
    const policy = {
      revision: 1,
      validFromMs: 1,
      expiresAtMs: 2,
      budgetMicros: 2176,
      principals: [],
      entries: [{ entryId: 'getting-started', envelopeSha256 }],
    };
    expect(matchesDevPilotEnvelope(policy, question)).toBe(true);
    expect(matchesDevPilotEnvelope({ ...policy, entries: [] }, question)).toBe(false);
    expect(
      matchesDevPilotEnvelope(
        { ...policy, entries: [{ entryId: 'getting-started', envelopeSha256: 'a'.repeat(64) }] },
        question,
      ),
    ).toBe(false);
  });
});
