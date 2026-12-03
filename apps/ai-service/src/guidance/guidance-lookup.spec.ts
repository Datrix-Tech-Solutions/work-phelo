import * as catalog from './guidance-catalog';
import { lookupPublishedGuidance } from './guidance-lookup';
import { IN_APP_GUIDANCE_QUESTIONS } from './guidance-questions';

const release = catalog.IN_APP_GUIDANCE_RELEASE;
const v2 = catalog.buildGuidancePublication(release);
if (!v2) throw new Error('Expected a valid Product Guidance v2 publication');

const noMatch = { status: 'no_match' };
const invalid = { status: 'invalid_input' };
const unavailable = { status: 'unavailable' };
const nextVersion = 'workphelo-in-app-guidance-v3';

afterEach(() => jest.restoreAllMocks());

describe('published Product Guidance lookup', () => {
  it('returns the exact answer and attribution for both selectors in canonical order', () => {
    expect(v2.entries.map(({ id, question }) => [id, question])).toStrictEqual([
      ['getting-started', 'How do I get started with WorkPhelo?'],
      ['employee-records-and-access', 'How are employee records different from user access?'],
    ]);
    for (const { id, question, answer } of v2.entries) {
      const expected = {
        status: 'matched',
        answer,
        source: { id, question, releaseVersion: 'workphelo-in-app-guidance-v2' },
      };
      expect(lookupPublishedGuidance({ by: 'id', value: id })).toStrictEqual(expected);
      expect(lookupPublishedGuidance({ by: 'question', value: question })).toStrictEqual(expected);
    }
  });

  it('excludes both drafts by ID and by canonical question', () => {
    expect(lookupPublishedGuidance({ by: 'id', value: 'demo-capabilities' })).toStrictEqual(
      noMatch,
    );
    expect(
      lookupPublishedGuidance({ by: 'question', value: 'What can this demo do?' }),
    ).toStrictEqual(noMatch);
    expect(lookupPublishedGuidance({ by: 'id', value: 'conversation-privacy' })).toStrictEqual(
      noMatch,
    );
    expect(
      lookupPublishedGuidance({ by: 'question', value: 'Who can read my demo conversation?' }),
    ).toStrictEqual(noMatch);
  });

  it.each(IN_APP_GUIDANCE_QUESTIONS.entries.slice(4))(
    'excludes the new draft $id by ID and by exact question',
    ({ id, question }) => {
      expect(lookupPublishedGuidance({ by: 'id', value: id })).toStrictEqual(noMatch);
      expect(lookupPublishedGuidance({ by: 'question', value: question })).toStrictEqual(noMatch);
    },
  );

  it('attributes an expanded-catalog publication to its public release and honors withdrawal', () => {
    const { id, question } = IN_APP_GUIDANCE_QUESTIONS.entries[4];
    const answer = 'Synthetic reviewed answer.';
    const published = {
      ...release,
      version: nextVersion,
      entries: release.entries.map((entry) =>
        entry.id === id ? { id, status: 'published' as const, answer } : entry,
      ),
    } satisfies typeof release;
    const replacement = jest.replaceProperty(catalog, 'IN_APP_GUIDANCE_RELEASE', published);
    const expected = {
      status: 'matched',
      answer,
      source: { id, question, releaseVersion: nextVersion },
    };
    expect(lookupPublishedGuidance({ by: 'id', value: id })).toStrictEqual(expected);
    expect(lookupPublishedGuidance({ by: 'question', value: question })).toStrictEqual(expected);

    replacement.replaceValue({
      ...published,
      version: 'workphelo-in-app-guidance-v4',
      entries: published.entries.map((entry) =>
        entry.id === id ? { id, status: 'withdrawn' as const, answer: null } : entry,
      ),
    });
    expect(lookupPublishedGuidance({ by: 'id', value: id })).toStrictEqual(noMatch);
    expect(lookupPublishedGuidance({ by: 'question', value: question })).toStrictEqual(noMatch);
  });

  it('uses the new snapshot after withdrawal and pairs the revised answer with its new version', () => {
    const [gettingStarted, employeeRecords] = v2.entries;
    const revisedAnswer = 'Revised published employee guidance.';
    jest.replaceProperty(catalog, 'IN_APP_GUIDANCE_RELEASE', {
      ...release,
      version: nextVersion,
      entries: release.entries.map((entry) => {
        if (entry.id === gettingStarted.id)
          return { ...entry, status: 'withdrawn' as const, answer: null };
        if (entry.id === employeeRecords.id)
          return { ...entry, status: 'published' as const, answer: revisedAnswer };
        return entry;
      }),
    });

    expect(lookupPublishedGuidance({ by: 'id', value: gettingStarted.id })).toStrictEqual(noMatch);
    expect(
      lookupPublishedGuidance({ by: 'question', value: gettingStarted.question }),
    ).toStrictEqual(noMatch);
    expect(lookupPublishedGuidance({ by: 'id', value: employeeRecords.id })).toStrictEqual({
      status: 'matched',
      answer: revisedAnswer,
      source: {
        id: employeeRecords.id,
        question: employeeRecords.question,
        releaseVersion: nextVersion,
      },
    });
  });

  it('returns no match for a valid empty publication', () => {
    jest.replaceProperty(catalog, 'IN_APP_GUIDANCE_RELEASE', {
      ...release,
      entries: release.entries.map(({ id }) => ({ id, status: 'draft' as const, answer: null })),
    });
    expect(lookupPublishedGuidance({ by: 'id', value: 'getting-started' })).toStrictEqual(noMatch);
  });

  it('fails the entire lookup if a different record makes the release invalid', () => {
    jest.replaceProperty(catalog, 'IN_APP_GUIDANCE_RELEASE', {
      ...release,
      entries: release.entries.map((entry) =>
        entry.id === 'conversation-privacy' ? { ...entry, id: 'demo-capabilities' } : entry,
      ),
    });
    expect(lookupPublishedGuidance({ by: 'id', value: 'getting-started' })).toStrictEqual(
      unavailable,
    );
  });

  it('returns unavailable without exposing the reason if the source cannot be read', () => {
    jest.spyOn(catalog, 'buildGuidancePublication').mockImplementation(() => {
      throw new Error('Private source error');
    });
    expect(lookupPublishedGuidance({ by: 'id', value: 'getting-started' })).toStrictEqual(
      unavailable,
    );
  });

  it('returns ambiguity without disclosing either entry and confines matching to the selected mode', () => {
    const [first, second] = v2.entries;
    const sharedQuestion = first.id;
    jest.spyOn(catalog, 'buildGuidancePublication').mockReturnValue({
      version: v2.version,
      entries: [
        { ...first, question: sharedQuestion },
        { ...second, question: sharedQuestion },
      ],
    });
    expect(lookupPublishedGuidance({ by: 'question', value: sharedQuestion })).toStrictEqual({
      status: 'ambiguous',
    });
    expect(lookupPublishedGuidance({ by: 'id', value: sharedQuestion })).toStrictEqual({
      status: 'matched',
      answer: first.answer,
      source: { id: first.id, question: sharedQuestion, releaseVersion: v2.version },
    });
  });

  it.each([
    { by: 'id', value: 'unknown-topic' },
    { by: 'question', value: 'How do I sign in?' },
    { by: 'question', value: 'how do I get started with WorkPhelo?' },
    { by: 'question', value: ' How do I get started with WorkPhelo?' },
    { by: 'question', value: 'How do I get started with WorkPhelo?\n' },
    { by: 'question', value: 'getting-started' },
  ])('does not widen exact matching for %j', (selector) => {
    expect(lookupPublishedGuidance(selector)).toStrictEqual(noMatch);
  });

  it.each([
    null,
    undefined,
    'getting-started',
    [],
    {},
    { by: 'id' },
    { by: 'question', value: 123 },
    { by: 'text', value: 'getting-started' },
    { by: 'id', value: 'getting-started', extra: true },
    { by: 'id', value: 'getting-started', [Symbol()]: true },
    { by: 'id', value: 'Getting-started' },
    { by: 'id', value: 'getting-started\n' },
    { by: 'id', value: 'employé' },
    { by: 'question', value: ' \t\n' },
    { by: 'question', value: '\ud800' },
    { by: 'question', value: '\udc00' },
  ])('returns only invalid_input for malformed selector %j', (selector) => {
    expect(lookupPublishedGuidance(selector)).toStrictEqual(invalid);
  });

  it('rejects accessor and unreadable selectors before consulting the publication', () => {
    const get = jest.fn(() => 'getting-started');
    const accessor = Object.defineProperty({ by: 'id' }, 'value', { get });
    const proxy = Proxy.revocable({ by: 'id', value: 'getting-started' }, {});
    proxy.revoke();
    const source = jest.spyOn(catalog, 'buildGuidancePublication');
    expect(lookupPublishedGuidance(accessor)).toStrictEqual(invalid);
    expect(lookupPublishedGuidance(proxy.proxy)).toStrictEqual(invalid);
    expect(get).not.toHaveBeenCalled();
    expect(source).not.toHaveBeenCalled();
  });

  it('accepts exactly 64 ASCII ID bytes and 256 UTF-8 question bytes', () => {
    const id = 'a'.repeat(64);
    const question = '🙂'.repeat(64);
    expect(lookupPublishedGuidance({ by: 'id', value: id })).toStrictEqual(noMatch);
    expect(lookupPublishedGuidance({ by: 'id', value: id + 'a' })).toStrictEqual(invalid);
    expect(lookupPublishedGuidance({ by: 'question', value: question })).toStrictEqual(noMatch);
    expect(lookupPublishedGuidance({ by: 'question', value: question + 'a' })).toStrictEqual(
      invalid,
    );
  });

  it('preserves the validator’s exact 1,024-byte answer limit', () => {
    const answer = '🙂'.repeat(256);
    const withAnswer = (replacement: string): typeof release => ({
      ...release,
      entries: release.entries.map((entry) =>
        entry.id === 'getting-started'
          ? { ...entry, status: 'published', answer: replacement }
          : entry,
      ),
    });
    const record = jest.replaceProperty(catalog, 'IN_APP_GUIDANCE_RELEASE', withAnswer(answer));
    expect(lookupPublishedGuidance({ by: 'id', value: 'getting-started' })).toMatchObject({
      status: 'matched',
      answer,
    });
    record.replaceValue(withAnswer(answer + 'a'));
    expect(lookupPublishedGuidance({ by: 'id', value: 'getting-started' })).toStrictEqual(
      unavailable,
    );
  });

  it('bounds the serialized match, including attribution and JSON escaping', () => {
    const [entry] = v2.entries;
    const expected = {
      status: 'matched',
      answer: entry.answer,
      source: { id: entry.id, question: '', releaseVersion: v2.version },
    };
    const resultOverhead = Buffer.byteLength(JSON.stringify(expected));
    const question =
      '"'.repeat(Math.floor((8_192 - resultOverhead) / 2)) +
      'a'.repeat((8_192 - resultOverhead) % 2);
    const source = jest.spyOn(catalog, 'buildGuidancePublication');
    const setQuestion = (value: string) =>
      source.mockReturnValue({ version: v2.version, entries: [{ ...entry, question: value }] });
    const selector = { by: 'id', value: entry.id };
    setQuestion(question);
    const result = lookupPublishedGuidance(selector);
    expect(result).toStrictEqual({ ...expected, source: { ...expected.source, question } });
    expect(Buffer.byteLength(JSON.stringify(result))).toBe(8_192);
    setQuestion(question + 'a');
    expect(lookupPublishedGuidance(selector)).toStrictEqual(unavailable);
  });

  it('loads and matches without persistence, Redis admission, mock inference, or outbound execution', () => {
    const forbidden = [
      '../persistence/persistence.module',
      '../../../api-gateway/src/proxy/ai-rate-admission',
      '../inference/mock.provider',
      '../inference/provider.factory',
      '../inference/outbound-execution',
    ];
    try {
      for (const path of forbidden) {
        jest.doMock(path, () => {
          throw new Error(`Lookup loaded forbidden dependency ${path}`);
        });
      }
      jest.isolateModules(() => {
        const lookup = jest.requireActual<typeof import('./guidance-lookup')>('./guidance-lookup');
        expect(lookup.lookupPublishedGuidance({ by: 'id', value: 'getting-started' }).status).toBe(
          'matched',
        );
      });
    } finally {
      for (const path of forbidden) jest.dontMock(path);
    }
  });
});
