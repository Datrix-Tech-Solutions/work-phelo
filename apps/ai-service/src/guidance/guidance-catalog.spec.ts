import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';
import {
  EXTERNAL_GUIDANCE_PURPOSE,
  PRODUCT_GUIDANCE_APPROVALS,
} from '../inference/product-guidance-approvals';
import { buildApprovedGuidanceInput } from '../inference/approved-guidance-input';
import {
  buildGuidancePublication,
  guidanceContentDigest,
  IN_APP_GUIDANCE_RELEASE,
} from './guidance-catalog';

const now = Date.parse('2030-06-15T12:00:00.000Z');
const { version, sourceCatalogVersion } = IN_APP_GUIDANCE_RELEASE;
const empty = { version: null, entries: [] };

function reviewed(index = 0, answer = 'Synthetic review fixture answer.') {
  const { id, question } = PRODUCT_GUIDANCE_CATALOG.entries[index];
  const approval = {
    status: 'approved',
    reviewerId: '123456',
    reviewUrl: 'https://github.com/Datrix-Tech-Solutions/work-phelo/pull/123#pullrequestreview-456',
    decidedAt: '2030-06-14T12:00:00.000Z',
    expiresAt: '2030-07-01T12:00:00.000Z',
    reviewedContentSha256: guidanceContentDigest(version, sourceCatalogVersion, {
      id,
      question,
      answer,
    }),
  };
  return { id, question, answer, approval };
}

function releaseWith(...published: ReturnType<typeof reviewed>[]) {
  return {
    ...IN_APP_GUIDANCE_RELEASE,
    entries: IN_APP_GUIDANCE_RELEASE.entries.map((entry) => {
      const reviewedEntry = published.find(({ id }) => id === entry.id);
      return reviewedEntry
        ? {
            ...entry,
            answer: reviewedEntry.answer,
            decisions: [...entry.decisions, reviewedEntry.approval],
          }
        : entry;
    }),
  };
}

describe('in-app Product Guidance publication', () => {
  it('starts empty and preserves all four source questions verbatim', () => {
    expect(PRODUCT_GUIDANCE_CATALOG.entries.map(({ question }) => question)).toEqual([
      'What can this demo do?',
      'How do I get started with WorkPhelo?',
      'How are employee records different from user access?',
      'Who can read my demo conversation?',
    ]);
    expect(IN_APP_GUIDANCE_RELEASE.entries).toEqual(
      PRODUCT_GUIDANCE_CATALOG.entries.map(({ id }) => ({
        id,
        answer: null,
        decisions: [{ status: 'pending' }],
      })),
    );
    expect(buildGuidancePublication(IN_APP_GUIDANCE_RELEASE, now)).toStrictEqual(empty);
  });

  it('publishes independently reviewed entries in source order and exposes only public fields', () => {
    const first = reviewed();
    const third = reviewed(2);
    const release = releaseWith(third, first);
    release.entries.reverse();
    const publication = buildGuidancePublication(release, now);
    expect(publication).toStrictEqual({
      version,
      entries: [first, third].map(({ id, question, answer }) => ({ id, question, answer })),
    });
    expect(Object.isFrozen(publication)).toBe(true);
    expect(Object.isFrozen(publication?.entries)).toBe(true);
    expect(Object.isFrozen(publication?.entries[0])).toBe(true);
    for (const entry of PRODUCT_GUIDANCE_CATALOG.entries)
      expect(buildApprovedGuidanceInput(entry.question)).toBeUndefined();
    expect(
      PRODUCT_GUIDANCE_APPROVALS.every((entry) => entry.decisions[0].status === 'pending'),
    ).toBe(true);
  });

  it.each([
    ['no decision history', []],
    ['pending draft', [{ status: 'pending' }]],
    ['missing initial pending decision', [reviewed().approval]],
    ['rejected', [{ status: 'pending' }, { ...reviewed().approval, status: 'rejected' }]],
    [
      'revoked',
      [{ status: 'pending' }, reviewed().approval, { ...reviewed().approval, status: 'revoked' }],
    ],
    ['duplicate approval', [{ status: 'pending' }, reviewed().approval, reviewed().approval]],
    ['missing reviewer', [{ status: 'pending' }, { ...reviewed().approval, reviewerId: '' }]],
    [
      'malformed reviewer',
      [{ status: 'pending' }, { ...reviewed().approval, reviewerId: 'staff' }],
    ],
    [
      'generic review URL',
      [
        { status: 'pending' },
        {
          ...reviewed().approval,
          reviewUrl: 'https://github.com/Datrix-Tech-Solutions/work-phelo/pull/123',
        },
      ],
    ],
    [
      'expired',
      [{ status: 'pending' }, { ...reviewed().approval, expiresAt: new Date(now).toISOString() }],
    ],
    ['missing expiry', [{ status: 'pending' }, { ...reviewed().approval, expiresAt: undefined }]],
    [
      'invalid date',
      [{ status: 'pending' }, { ...reviewed().approval, expiresAt: '2030-06-31T12:00:00.000Z' }],
    ],
    [
      'future decision',
      [{ status: 'pending' }, { ...reviewed().approval, decidedAt: '2030-06-16T12:00:00.000Z' }],
    ],
    [
      'contradictory timestamps',
      [
        { status: 'pending' },
        {
          ...reviewed().approval,
          decidedAt: '2030-06-16T12:00:00.000Z',
          expiresAt: '2030-06-15T12:00:00.000Z',
        },
      ],
    ],
    [
      'wrong digest',
      [{ status: 'pending' }, { ...reviewed().approval, reviewedContentSha256: '0'.repeat(64) }],
    ],
  ])('withholds %s while keeping independently approved content', (_why, decisions) => {
    const second = reviewed(1);
    const release = releaseWith(reviewed(), second);
    const entries = [{ ...release.entries[0], decisions }, ...release.entries.slice(1)];
    expect(buildGuidancePublication({ ...release, entries }, now)).toStrictEqual({
      version,
      entries: [{ id: second.id, question: second.question, answer: second.answer }],
    });
  });

  it('invalidates approval when the answer, question binding, release version, or entry changes', () => {
    const approved = reviewed();
    const release = releaseWith(approved);
    const [first, second, ...others] = release.entries;
    expect(
      buildGuidancePublication({ ...release, version: 'workphelo-in-app-guidance-v2' }, now),
    ).toStrictEqual(empty);
    expect(
      buildGuidancePublication(
        {
          ...release,
          entries: [{ ...first, answer: 'Edited answer' }, second, ...others],
        },
        now,
      ),
    ).toStrictEqual(empty);
    expect(
      buildGuidancePublication(
        {
          ...release,
          entries: [
            first,
            { ...second, decisions: first.decisions, answer: first.answer },
            ...others,
          ],
        },
        now,
      )?.entries.map(({ id }) => id),
    ).toEqual([first.id]);
    const alteredQuestionDigest = guidanceContentDigest(version, sourceCatalogVersion, {
      ...approved,
      question: 'Another question?',
    });
    expect(
      buildGuidancePublication(
        releaseWith({
          ...approved,
          approval: { ...approved.approval, reviewedContentSha256: alteredQuestionDigest },
        }),
        now,
      ),
    ).toStrictEqual(empty);
  });

  it.each([
    { purpose: EXTERNAL_GUIDANCE_PURPOSE },
    { sourceCatalogVersion: 'workphelo-product-guidance-v2' },
    { entries: [] },
    { entries: Array.from({ length: 4 }, () => IN_APP_GUIDANCE_RELEASE.entries[0]) },
  ])('rejects inconsistent release structure', (changes) => {
    expect(
      buildGuidancePublication({ ...IN_APP_GUIDANCE_RELEASE, ...changes }, now),
    ).toBeUndefined();
  });

  it('enforces answer and serialized response byte limits', () => {
    const oversized = reviewed(0, '€'.repeat(342));
    expect(buildGuidancePublication(releaseWith(oversized), now)).toStrictEqual(empty);
    const escaped = Array.from({ length: 4 }, (_, index) => reviewed(index, 'a\u0001'.repeat(512)));
    expect(buildGuidancePublication(releaseWith(...escaped), now)).toBeUndefined();
  });
});
