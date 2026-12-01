import { buildApprovedGuidanceInput } from '../inference/approved-guidance-input';
import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';
import {
  EXTERNAL_GUIDANCE_PURPOSE,
  PRODUCT_GUIDANCE_APPROVALS,
} from '../inference/product-guidance-approvals';
import { buildGuidancePublication, IN_APP_GUIDANCE_RELEASE } from './guidance-catalog';

const empty = { version: null, entries: [] };
const release = IN_APP_GUIDANCE_RELEASE;
const version = 'workphelo-in-app-guidance-v2';
const [first, second, third, fourth] = release.entries;

function replaceFirst(record: unknown) {
  return { ...release, entries: [record, second, third, fourth] };
}

describe('in-app Product Guidance publication', () => {
  it('keeps all four canonical IDs and questions verbatim and starts with distinct draft copy', () => {
    expect(PRODUCT_GUIDANCE_CATALOG.entries.map(({ id, question }) => [id, question])).toEqual([
      ['demo-capabilities', 'What can this demo do?'],
      ['getting-started', 'How do I get started with WorkPhelo?'],
      ['employee-records-and-access', 'How are employee records different from user access?'],
      ['conversation-privacy', 'Who can read my demo conversation?'],
    ]);
    const demoAnswers = new Set(PRODUCT_GUIDANCE_CATALOG.entries.map(({ answer }) => answer));
    expect(release.entries.map(({ id }) => id)).toStrictEqual(
      PRODUCT_GUIDANCE_CATALOG.entries.map(({ id }) => id),
    );
    for (const entry of release.entries) {
      expect(entry.status).toBe('draft');
      expect(typeof entry.answer).toBe('string');
      expect(entry.answer).toBeTruthy();
      expect(demoAnswers.has(entry.answer ?? '')).toBe(false);
    }
    expect(buildGuidancePublication(release)).toStrictEqual(empty);
  });

  it('publishes independently in canonical order with only public fields', () => {
    const entries = [
      { ...third, status: 'published', answer: 'Reviewed HR guidance.' },
      fourth,
      { ...first, status: 'published', answer: 'Reviewed panel guidance.' },
      { ...second, answer: null },
    ];
    const publication = buildGuidancePublication({ ...release, version, entries });
    expect(publication).toStrictEqual({
      version,
      entries: [
        { id: first.id, question: 'What can this demo do?', answer: 'Reviewed panel guidance.' },
        {
          id: third.id,
          question: 'How are employee records different from user access?',
          answer: 'Reviewed HR guidance.',
        },
      ],
    });
    expect(Object.isFrozen(publication)).toBe(true);
    expect(Object.isFrozen(publication?.entries)).toBe(true);
    expect(Object.isFrozen(publication?.entries[0])).toBe(true);
  });

  it('honors withdrawals in later releases and returns the empty contract after the last withdrawal', () => {
    const published = { ...first, status: 'published', answer: 'Reviewed panel guidance.' };
    const withdrawn = { ...first, status: 'withdrawn', answer: null };
    const stillPublished = { ...second, status: 'published', answer: 'Reviewed sign-in guidance.' };
    const publishedRelease = {
      ...release,
      version,
      entries: [published, stillPublished, third, fourth],
    };
    const withdrawalRelease = {
      ...publishedRelease,
      version: 'workphelo-in-app-guidance-v3',
      entries: [withdrawn, stillPublished, third, fourth],
    };
    expect(buildGuidancePublication(publishedRelease)?.entries.map(({ id }) => id)).toStrictEqual([
      first.id,
      second.id,
    ]);
    expect(buildGuidancePublication(withdrawalRelease)).toStrictEqual({
      version: 'workphelo-in-app-guidance-v3',
      entries: [
        {
          id: second.id,
          question: 'How do I get started with WorkPhelo?',
          answer: stillPublished.answer,
        },
      ],
    });
    expect(
      buildGuidancePublication({
        ...withdrawalRelease,
        version: 'workphelo-in-app-guidance-v4',
        entries: [withdrawn, { ...second, status: 'withdrawn', answer: null }, third, fourth],
      }),
    ).toStrictEqual(empty);
  });

  it('keeps source-controlled in-app publication separate from external approval', () => {
    expect(
      buildGuidancePublication({
        ...replaceFirst({ ...first, status: 'published', answer: 'Reviewed panel guidance.' }),
        version,
      })?.entries,
    ).toHaveLength(1);

    for (const entry of PRODUCT_GUIDANCE_CATALOG.entries)
      expect(buildApprovedGuidanceInput(entry.question)).toBeUndefined();
    expect(PRODUCT_GUIDANCE_APPROVALS.map(({ decisions }) => decisions)).toStrictEqual(
      PRODUCT_GUIDANCE_CATALOG.entries.map(() => [{ status: 'pending' }]),
    );
  });

  it.each([
    ['extra release field', { reviewer: 'unexpected' }],
    ['invalid version', { version: 'v2' }],
    ['noncanonical version', { version: 'workphelo-in-app-guidance-v02' }],
    ['wrong source version', { sourceCatalogVersion: 'workphelo-product-guidance-v2' }],
    ['wrong purpose', { purpose: EXTERNAL_GUIDANCE_PURPOSE }],
    ['missing records', { entries: [first, second, third] }],
    ['extra records', { entries: [...release.entries, first] }],
    ['duplicate ID', { entries: [second, second, third, fourth] }],
  ])('rejects a release with %s', (_reason, change) => {
    expect(buildGuidancePublication({ ...release, ...change })).toBeUndefined();
  });

  it.each([
    ['unknown ID', { ...first, id: 'another-question' }],
    ['unexpected question field', { ...first, question: 'A different question?' }],
    ['legacy approval metadata', { ...first, decisions: [{ status: 'approved' }] }],
    ['unsupported status', { ...first, status: 'approved' }],
    ['missing answer property', { id: first.id, status: 'published' }],
    ['null published answer', { ...first, status: 'published', answer: null }],
    ['blank published answer', { ...first, status: 'published', answer: ' \n' }],
    ['invalid Unicode', { ...first, status: 'published', answer: '\ud800' }],
    ['withdrawn text', { ...first, status: 'withdrawn', answer: 'Do not serve this.' }],
    ['invalid draft answer', { ...first, answer: 123 }],
    ['overlong draft answer', { ...first, answer: '€'.repeat(342) }],
    ['overlong published answer', { ...first, status: 'published', answer: '€'.repeat(342) }],
  ])('rejects the entire release with %s', (_reason, entry) => {
    expect(buildGuidancePublication(replaceFirst(entry))).toBeUndefined();
  });

  it('enforces both the UTF-8 answer ceiling and the serialized response ceiling', () => {
    const answer = '€'.repeat(341) + 'a';
    expect(
      buildGuidancePublication(replaceFirst({ ...first, status: 'published', answer }))?.entries[0]
        .answer,
    ).toBe(answer);
    const entries = release.entries.map((entry) => ({
      ...entry,
      status: 'published',
      answer: '\\'.repeat(1_024),
    }));
    expect(buildGuidancePublication({ ...release, version, entries })).toBeUndefined();
  });
});
