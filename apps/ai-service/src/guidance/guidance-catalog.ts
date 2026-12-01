import { createHash } from 'node:crypto';
import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';

const purpose = 'in-app-product-guidance';
const maxAnswerBytes = 1_024;
const maxPublicationBytes = 8_192;
const reviewReference =
  /^https:\/\/github\.com\/Datrix-Tech-Solutions\/work-phelo\/pull\/[1-9]\d{0,19}#pullrequestreview-[1-9]\d{0,19}$/;

type ReviewEvidence = Readonly<{
  reviewerId: string;
  reviewUrl: string;
  decidedAt: string;
  reviewedContentSha256: string;
}>;

type Decision =
  | Readonly<{ status: 'pending' }>
  | (ReviewEvidence & Readonly<{ status: 'approved'; expiresAt: string }>)
  | (ReviewEvidence & Readonly<{ status: 'rejected' | 'revoked' }>);

type DraftEntry = Readonly<{
  id: string;
  answer: string | null;
  decisions: readonly Decision[];
}>;

type Entry = Readonly<{ id: string; question: string; answer: string }>;
type Publication = Readonly<{ version: string | null; entries: readonly Entry[] }>;

export const IN_APP_GUIDANCE_RELEASE = Object.freeze({
  version: 'workphelo-in-app-guidance-v1',
  sourceCatalogVersion: 'workphelo-product-guidance-v1',
  purpose,
  entries: Object.freeze(
    PRODUCT_GUIDANCE_CATALOG.entries.map(
      ({ id }): DraftEntry =>
        Object.freeze({
          id,
          answer: null,
          decisions: Object.freeze([Object.freeze({ status: 'pending' as const })]),
        }),
    ),
  ),
});

export function guidanceContentDigest(
  version: string,
  sourceCatalogVersion: string,
  { id, question, answer }: Entry,
): string {
  const payload = JSON.stringify([purpose, version, sourceCatalogVersion, id, question, answer]);
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function utcTime(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))
    return NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : NaN;
}

function isPublished(decisions: unknown, digest: string, now: number): boolean {
  // The only publishable history is pending followed by one current approval.
  // Rejection, revocation and any contradictory history withhold the entry.
  if (!Array.isArray(decisions) || decisions.length !== 2) return false;
  const [pending, approval] = decisions as readonly unknown[];
  if (
    !hasKeys(pending, ['status']) ||
    pending.status !== 'pending' ||
    !hasKeys(approval, [
      'status',
      'reviewerId',
      'reviewUrl',
      'decidedAt',
      'reviewedContentSha256',
      'expiresAt',
    ]) ||
    approval.status !== 'approved' ||
    typeof approval.reviewerId !== 'string' ||
    !/^[1-9]\d{0,19}$/.test(approval.reviewerId) ||
    typeof approval.reviewUrl !== 'string' ||
    !reviewReference.test(approval.reviewUrl) ||
    approval.reviewedContentSha256 !== digest
  )
    return false;
  return utcTime(approval.decidedAt) <= now && now < utcTime(approval.expiresAt);
}

export function buildGuidancePublication(release: unknown, now: number): Publication | undefined {
  const source = PRODUCT_GUIDANCE_CATALOG;
  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !hasKeys(release, ['version', 'sourceCatalogVersion', 'purpose', 'entries']) ||
    typeof release.version !== 'string' ||
    !/^workphelo-in-app-guidance-v[1-9]\d{0,8}$/.test(release.version) ||
    release.sourceCatalogVersion !== source.version ||
    release.purpose !== purpose ||
    !Array.isArray(release.entries) ||
    release.entries.length !== source.entries.length
  )
    return undefined;

  const records = new Map<string, { answer: unknown; decisions: unknown }>();
  for (const entry of release.entries as readonly unknown[]) {
    if (
      !hasKeys(entry, ['id', 'answer', 'decisions']) ||
      typeof entry.id !== 'string' ||
      records.has(entry.id)
    )
      return undefined;
    records.set(entry.id, { answer: entry.answer, decisions: entry.decisions });
  }

  const entries: Entry[] = [];
  for (const { id, question } of source.entries) {
    const record = records.get(id);
    if (!record) return undefined;
    const { answer, decisions } = record;
    if (
      typeof answer !== 'string' ||
      !answer.trim() ||
      Buffer.byteLength(answer, 'utf8') > maxAnswerBytes ||
      Buffer.from(answer, 'utf8').toString('utf8') !== answer
    )
      continue;

    const entry = Object.freeze({ id, question, answer });
    const digest = guidanceContentDigest(release.version, source.version, entry);
    if (isPublished(decisions, digest, now)) entries.push(entry);
  }

  const publication = Object.freeze({
    version: entries.length ? release.version : null,
    entries: Object.freeze(entries),
  });
  if (Buffer.byteLength(JSON.stringify(publication), 'utf8') <= maxPublicationBytes)
    return publication;
}
