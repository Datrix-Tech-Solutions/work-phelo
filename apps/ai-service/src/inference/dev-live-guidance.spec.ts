import { createHash } from 'node:crypto';
import { matchesDevPilotEnvelope } from './dev-live-pilot.service';
import {
  allowsDevGuidanceTransition,
  followUpTopic,
  listDevLiveGuidance,
  resolveDevLiveGuidance,
} from './dev-live-guidance';
import * as publication from '../guidance/guidance-lookup';
import {
  ACCOUNTING_GUIDANCE_VERSION,
  contextualFollowUps,
  contextualStarters,
  CONTEXTUAL_GUIDANCE_VERSION,
  HR_TIME_GUIDANCE_VERSION,
} from './dev-contextual-guidance';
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
    ).toEqual([
      question,
      ...added.map((entry) => entry.question),
      ...contextualStarters.map((entry) => entry.question),
    ]);
    for (const input of [
      question + ' ',
      'How many leave days do I have left?',
      'Approve leave for employee Jane Doe',
      'Can I cancel my approved leave?',
      'How many hours did I work this week?',
      'What time did I clock in yesterday?',
      'Who was absent today?',
      'What is our cash balance?',
      'How much revenue have we generated?',
      'Which customers owe us money?',
      'Post this journal entry for me.',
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

  it.each([
    [
      contextualStarters[0],
      851,
      '4fdee61cb8c2e7898aec42ccf7273ec705bbc6edb9255d1157c3f70857a0b032',
    ],
    [
      contextualStarters[1],
      795,
      '2f8ea7ec5d0a39ac4f5b677f91f43142e490a1c8ca34bc3fd373a9a1aeb546ee',
    ],
  ] as const)('pins a versioned Time starter to its exact provider bytes', (entry, bytes, pin) => {
    const resolved = resolveDevLiveGuidance(entry.question)!;
    expect(resolved.binding.catalogVersion).toBe(HR_TIME_GUIDANCE_VERSION);
    expect(resolved.input).toEqual({ question: entry.question, answer: entry.answer });
    const body = serializeOpenAiResponsesBody(resolved.input, 128, true);
    expect(Buffer.byteLength(body)).toBe(bytes);
    expect(createHash('sha256').update(body).digest('hex')).toBe(pin);
    expect(allowsDevGuidanceTransition(entry.id)).toBe(true);
    expect(resolveDevLiveGuidance(entry.question + ' ')).toBeUndefined();
  });

  it('keeps Time Sheet follow-ups separate from Attendance and unrelated topics', () => {
    const [timesheet, attendance] = contextualStarters;
    const expanded = contextualFollowUps.filter(
      ({ catalogVersion }) => catalogVersion === HR_TIME_GUIDANCE_VERSION,
    );
    expect(expanded).toHaveLength(6);
    for (const entry of expanded) {
      const [allowed, denied] =
        entry.topic === timesheet.id ? [timesheet, attendance] : [attendance, timesheet];
      expect(allowsDevGuidanceTransition(entry.id, allowed.question)).toBe(true);
      expect(allowsDevGuidanceTransition(entry.id, denied.question)).toBe(false);
      expect(allowsDevGuidanceTransition(entry.id, question)).toBe(false);
      const body = serializeOpenAiResponsesBody(
        resolveDevLiveGuidance(entry.question)!.input,
        128,
        true,
      );
      expect(Buffer.byteLength(body)).toBeLessThan(2048);
      const { input } = JSON.parse(body) as { input: string };
      expect(JSON.parse(input)).toEqual({
        question: entry.question,
        reference: entry.answer,
      });
    }
  });

  it.each([
    [
      'accounting-account-types',
      870,
      '3cabeadd426de23df1465797fe004c73bd108ed4a6eb9a44953bd68ce21faf51',
    ],
    [
      'accounting-cash-flow-categories',
      884,
      '91dfc32423eae176e7313c2a72e92e06074fab00dea09e0613ae050ca6b20551',
    ],
    [
      'accounting-opening-balances',
      872,
      '3dc795b1a9b8a19d7ef71cdaffa368a9203e034599caeb21600e07a92d91c8d1',
    ],
    [
      'accounting-posted-manual-journal',
      954,
      '8a821f4686a79b8770b106346d66f7634f976baa5f0d172f97ee22ca540b7f2b',
    ],
    [
      'accounting-view-ledger-activity',
      857,
      'b0adc69aecbf4d1a6ca4ffc619ab4c61e573b8ee63ee6b1355d9099cd0e0789f',
    ],
    [
      'accounting-set-up-chart',
      853,
      '6db731dd6f40e09c591c60cd33e2bdd138846cdada5c3f3927983f39c9bf5042',
    ],
    [
      'accounting-save-journal-draft',
      940,
      '3cb5c32ed76f5d739c8981adf646d0c3922fe279673a1f5e7b722b0560052770',
    ],
    [
      'accounting-view-trial-balance',
      827,
      '15b227bc4ff3bd5c67d6cdfbb44dce13b0c2450f4d81c9872774565890c31ace',
    ],
  ] as const)(
    'pins Accounting guidance %s and refuses unaudited transitions',
    (id, bytes, digest) => {
      const entry = [...contextualStarters, ...contextualFollowUps].find(
        (candidate) => candidate.id === id,
      )!;
      const resolved = resolveDevLiveGuidance(entry.question)!;
      expect(resolved.binding).toMatchObject({
        entryId: id,
        catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
      });
      expect(resolved.input).toEqual({ question: entry.question, answer: entry.answer });
      const body = serializeOpenAiResponsesBody(resolved.input, 128, true);
      expect(Buffer.byteLength(body)).toBe(bytes);
      expect(createHash('sha256').update(body).digest('hex')).toBe(digest);
      const envelope = JSON.parse(body) as { input: string };
      expect(JSON.parse(envelope.input)).toEqual({
        question: entry.question,
        reference: entry.answer,
      });
      expect(resolveDevLiveGuidance(entry.question + ' ')).toBeUndefined();
      const topic = followUpTopic(id);
      if (topic) {
        const root = contextualStarters.find((starter) => starter.id === topic)!;
        expect(allowsDevGuidanceTransition(id, root.question)).toBe(true);
        expect(allowsDevGuidanceTransition(id, question)).toBe(false);
        expect(allowsDevGuidanceTransition(id)).toBe(false);
      } else {
        expect(allowsDevGuidanceTransition(id)).toBe(true);
      }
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
