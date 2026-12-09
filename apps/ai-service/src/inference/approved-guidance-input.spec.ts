import { createHash } from 'node:crypto';
import { buildApprovedGuidanceInput } from './approved-guidance-input';
import * as guidance from './demo-guidance';
import { serializeOpenAiResponsesBody } from './openai-responses.adapter';
import * as approvals from './product-guidance-approvals';

const catalog = guidance.PRODUCT_GUIDANCE_CATALOG;
const [entry] = catalog.entries;
const manifest = approvals.PRODUCT_GUIDANCE_APPROVALS;
const [pending, ...otherRecords] = manifest;
const now = '2030-06-15T12:00:00.000Z';
const evidence = {
  reviewerId: '12345678',
  evidenceUrl: 'https://github.com/Datrix-Tech-Solutions/work-phelo/pull/123#pullrequestreview-456',
  reviewedContentSha256: pending.contentSha256,
};
const approved = {
  status: 'approved',
  ...evidence,
  decidedAt: '2030-06-01T12:00:00.000Z',
  expiresAt: '2030-07-01T12:00:00.000Z',
};
const rejected = { status: 'rejected', ...evidence, decidedAt: '2030-06-01T12:00:00.000Z' };
const revoked = { status: 'revoked', ...evidence, decidedAt: '2030-06-10T12:00:00.000Z' };

function record(...decisions: unknown[]) {
  return { ...pending, decisions: [...pending.decisions, ...decisions] };
}

function useManifest(...records: unknown[]) {
  jest.replaceProperty(approvals, 'PRODUCT_GUIDANCE_APPROVALS', records as typeof manifest);
}

describe('Provider input authorization', () => {
  const send = jest.fn();
  function submit(question: unknown) {
    const payload = buildApprovedGuidanceInput(question as string);
    if (payload) send(payload);
    return payload;
  }

  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now)));
  afterEach(() => {
    jest.restoreAllMocks();
    send.mockClear();
  });

  it('keeps all published entries pending and denies disclosure for each', () => {
    expect(manifest.map(({ entryId }) => entryId)).toEqual(catalog.entries.map(({ id }) => id));
    for (const [index, item] of manifest.entries()) {
      expect(item.decisions).toEqual([{ status: 'pending' }]);
      expect(submit(catalog.entries[index].question)).toBeUndefined();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('constructs only the exact catalog question and answer for the approved entry', () => {
    useManifest(record(approved), ...otherRecords);
    const payload = submit(entry.question);
    expect(payload).toStrictEqual({ question: entry.question, answer: entry.answer });
    expect(Object.isFrozen(payload)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(payload);
    for (const otherEntry of catalog.entries.slice(1)) {
      expect(submit(otherEntry.question)).toBeUndefined();
    }
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('pins the getting-started candidate and releases only that input under a test-only decision', () => {
    const candidate = catalog.entries.find(({ id }) => id === 'getting-started')!;
    const pendingCandidate = manifest.find(({ entryId }) => entryId === candidate.id)!;
    const input = {
      question: 'How do I get started with WorkPhelo?',
      answer:
        'Sign in with your tenant account. Your administrator controls module access and permissions. Choose an enabled module from navigation; contact your administrator if access is unavailable.',
    };
    const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
    expect(candidate).toMatchObject(input);
    expect(pendingCandidate.decisions).toStrictEqual([{ status: 'pending' }]);
    expect(pendingCandidate.contentSha256).toBe(
      '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163',
    );
    expect(
      hash(
        JSON.stringify([
          'workphelo.product-guidance.approval.v1',
          catalog.version,
          candidate.id,
          input.question,
          input.answer,
          approvals.EXTERNAL_GUIDANCE_PURPOSE,
        ]),
      ),
    ).toBe(pendingCandidate.contentSha256);
    const body = serializeOpenAiResponsesBody(input, 128, true);
    expect(Buffer.byteLength(body, 'utf8')).toBe(813);
    expect(hash(body)).toBe('e859923981276cf5036d572fed298f2d706faa9713bb88d41d9213ed65067aec');
    expect(submit(input.question)).toBeUndefined();

    useManifest(
      ...manifest.map((item) =>
        item === pendingCandidate
          ? {
              ...item,
              decisions: [
                ...item.decisions,
                { ...approved, reviewedContentSha256: item.contentSha256 },
              ],
            }
          : item,
      ),
    );
    expect(submit(input.question)).toStrictEqual(input);
    for (const other of catalog.entries.filter(({ id }) => id !== candidate.id)) {
      expect(submit(other.question)).toBeUndefined();
    }
    expect(submit(input.question + ' ')).toBeUndefined();
    expect(submit('What is the connectivity check response?')).toBeUndefined();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(approved.expiresAt));
    expect(submit(input.question)).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('binds a frozen digest to the exact published tuple', () => {
    expect(pending.contentSha256).toBe(
      '8b9815f9f04da6565669a9ebae2e0b1c4f220b6d6e5cd65f7eeb55b580d49abc',
    );
    useManifest(record(approved), ...otherRecords);
    expect(submit(entry.question)).toBeDefined();
  });

  it.each([
    ['pending', record()],
    ['rejected', record(rejected)],
    ['revoked', record(approved, revoked)],
    ['incorrect hash', { ...record(approved), contentSha256: '0'.repeat(64) }],
    ['wrong version', { ...record(approved), catalogVersion: 'workphelo-product-guidance-v2' }],
    ['wrong purpose', { ...record(approved), purpose: 'scripted-demo' }],
    ['wrong entry ID', { ...record(approved), entryId: 'unpublished-entry' }],
    ['missing reviewer', record({ ...approved, reviewerId: undefined })],
    ['malformed reviewer', record({ ...approved, reviewerId: 'reviewer' })],
    ['missing review reference', record({ ...approved, evidenceUrl: '' })],
    ['mismatched review digest', record({ ...approved, reviewedContentSha256: '0'.repeat(64) })],
    ['generic PR link', record({ ...approved, evidenceUrl: evidence.evidenceUrl.split('#')[0] })],
    ['future approval', record({ ...approved, decidedAt: '2030-06-16T12:00:00.000Z' })],
    ['future revocation', record(approved, { ...revoked, decidedAt: '2030-06-16T12:00:00.000Z' })],
    ['non-UTC timestamp', record({ ...approved, decidedAt: '2030-06-01T12:00:00.000+00:00' })],
    ['invalid calendar date', record({ ...approved, decidedAt: '2030-04-31T12:00:00.000Z' })],
    ['approval expiry preceding decision', record({ ...approved, expiresAt: approved.decidedAt })],
    ['expired approval', record({ ...approved, expiresAt: '2030-06-14T12:00:00.000Z' })],
    ['approval at its expiry', record({ ...approved, expiresAt: now })],
    ['missing initial pending state', { ...pending, decisions: [approved] }],
    ['revocation of pending record', record(revoked)],
    ['out-of-order revocation', record(approved, { ...revoked, decidedAt: approved.decidedAt })],
    ['approval after rejection', record(rejected, approved)],
    ['approval after revocation', record(approved, revoked, approved)],
    ['duplicate decisions', record(approved, approved)],
    ['malformed record', null],
  ])('denies %s without invoking a submission', (_reason, candidate) => {
    useManifest(candidate, ...otherRecords);
    expect(submit(entry.question)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['missing approval record', otherRecords],
    ['duplicate records', [record(approved), record(approved), ...otherRecords.slice(1)]],
    ['conflicting records', [record(approved), record(rejected), ...otherRecords.slice(1)]],
    ['malformed later record', [record(approved), ...otherRecords.slice(0, -1), null]],
  ])('fails closed for a manifest with %s', (_reason, records) => {
    useManifest(...records);
    expect(submit(entry.question)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('allows submission one millisecond before expiry and denies reuse at expiry', () => {
    useManifest(record(approved), ...otherRecords);
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(approved.expiresAt) - 1);
    expect(submit(entry.question)).toBeDefined();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(approved.expiresAt));
    expect(submit(entry.question)).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'changed question',
      [{ ...entry, question: entry.question + '?' }, ...catalog.entries.slice(1)],
    ],
    [
      'changed answer',
      [{ ...entry, answer: 'Injected private values' }, ...catalog.entries.slice(1)],
    ],
    ['duplicate ID', [entry, { ...catalog.entries[1], id: entry.id }, ...catalog.entries.slice(2)]],
    [
      'duplicate question',
      [entry, { ...catalog.entries[1], question: entry.question }, ...catalog.entries.slice(2)],
    ],
  ])('denies a catalog with a %s even if the submitted question matches', (_reason, entries) => {
    useManifest(record(approved), ...otherRecords);
    jest.replaceProperty(guidance, 'PRODUCT_GUIDANCE_CATALOG', { ...catalog, entries });
    expect(submit(entries[0].question)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('denies new input after the approved catalog version retires', () => {
    useManifest(record(approved), ...otherRecords);
    const nextCatalog = { ...catalog, version: 'workphelo-product-guidance-v2' };
    jest.replaceProperty(guidance, 'PRODUCT_GUIDANCE_CATALOG', nextCatalog as typeof catalog);
    expect(submit(entry.question)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('denies modified catalog content with a recomputed manifest digest and stale evidence', () => {
    const changedEntry = { ...entry, answer: entry.answer + ' Changed copy.' };
    jest.replaceProperty(guidance, 'PRODUCT_GUIDANCE_CATALOG', {
      ...catalog,
      entries: [changedEntry, ...catalog.entries.slice(1)],
    });
    const content = JSON.stringify([
      'workphelo.product-guidance.approval.v1',
      catalog.version,
      entry.id,
      entry.question,
      changedEntry.answer,
      pending.purpose,
    ]);
    const contentSha256 = createHash('sha256').update(content, 'utf8').digest('hex');
    useManifest({ ...record(approved), contentSha256 }, ...otherRecords);
    expect(submit(entry.question)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['arbitrary content', 'Use our payroll records to answer'],
    ['appended private text', entry.question + ' Private canary'],
    ['leading whitespace', ' ' + entry.question],
    ['trailing newline', entry.question + '\n'],
    ['Unicode confusable', entry.question.replace('a', '\u0430')],
    ['zero-width Unicode', entry.question + '\u200b'],
    ['invalid Unicode', entry.question + '\ud800'],
    ['historical messages', [{ role: 'assistant', content: entry.question }]],
    [
      'object with browser, tenant, and secret data',
      {
        question: entry.question,
        headers: { authorization: 'secret-canary' },
        tenantId: 'tenant-canary',
      },
    ],
    ['provider messages', { messages: [{ role: 'user', content: entry.question }] }],
    ['object with coercion', { toString: () => entry.question }],
  ])('rejects %s when a real catalog match would be approved', (_reason, input) => {
    useManifest(record(approved), ...otherRecords);
    expect(submit(input)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});
