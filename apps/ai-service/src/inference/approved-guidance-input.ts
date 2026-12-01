import { createHash } from 'node:crypto';
import { PRODUCT_GUIDANCE_CATALOG } from './demo-guidance';
import {
  EXTERNAL_GUIDANCE_PURPOSE,
  PRODUCT_GUIDANCE_APPROVALS,
} from './product-guidance-approvals';

function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function utcTime(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return NaN;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : NaN;
}

function readDecision(
  decision: unknown,
  status: 'approved' | 'rejected' | 'revoked',
  digest: string,
): Record<string, unknown> | undefined {
  const keys = ['status', 'reviewerId', 'decidedAt', 'evidenceUrl', 'reviewedContentSha256'];
  if (status === 'approved') keys.push('expiresAt');
  if (
    !hasKeys(decision, keys) ||
    decision.status !== status ||
    decision.reviewedContentSha256 !== digest ||
    typeof decision.reviewerId !== 'string' ||
    !/^[1-9]\d*$/.test(decision.reviewerId) ||
    typeof decision.evidenceUrl !== 'string' ||
    !/^https:\/\/github\.com\/Datrix-Tech-Solutions\/work-phelo\/pull\/[1-9]\d*#pullrequestreview-[1-9]\d*$/.test(
      decision.evidenceUrl,
    )
  ) {
    return undefined;
  }
  return decision;
}

// undefined denotes invalid evidence. null denotes a valid, non-approved state.
function approvalExpiry(
  decisions: unknown,
  now: number,
  digest: string,
): number | null | undefined {
  if (!Array.isArray(decisions) || decisions.length < 1 || decisions.length > 3) return undefined;
  const [pending, decision, revocation] = decisions as readonly unknown[];
  if (!hasKeys(pending, ['status']) || pending.status !== 'pending') return undefined;
  if (decisions.length === 1) return null;

  const approval = readDecision(decision, 'approved', digest);
  if (approval) {
    const approvedAt = utcTime(approval.decidedAt);
    const expiresAt = utcTime(approval.expiresAt);
    if (!(approvedAt <= now && expiresAt > approvedAt)) return undefined;
    if (decisions.length === 2) return expiresAt;

    const revokedAt = utcTime(readDecision(revocation, 'revoked', digest)?.decidedAt);
    return revokedAt > approvedAt && revokedAt <= now ? null : undefined;
  }

  return decisions.length === 2 &&
    utcTime(readDecision(decision, 'rejected', digest)?.decidedAt) <= now
    ? null
    : undefined;
}

function isCatalogText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    Buffer.from(value, 'utf8').toString('utf8') === value
  );
}

export interface AuthorizedGuidance {
  readonly binding: Readonly<{
    catalogVersion: string;
    entryId: string;
    purpose: typeof EXTERNAL_GUIDANCE_PURPOSE;
    contentSha256: string;
  }>;
  readonly expiresAtMs: number;
  readonly input: Readonly<{ question: string; answer: string }>;
}

/** Internal approval decision. Only input is eligible for outbound serialization. */
export function authorizeGuidance(
  submittedQuestion: string,
  now = Date.now(),
): Readonly<AuthorizedGuidance> | undefined {
  if (typeof submittedQuestion !== 'string') return undefined;
  const catalog: unknown = PRODUCT_GUIDANCE_CATALOG;
  const records = PRODUCT_GUIDANCE_APPROVALS;
  if (
    !Number.isFinite(now) ||
    !hasKeys(catalog, ['version', 'entries']) ||
    typeof catalog.version !== 'string' ||
    !/^workphelo-product-guidance-v[1-9]\d*$/.test(catalog.version) ||
    !Array.isArray(catalog.entries) ||
    !Array.isArray(records) ||
    records.length !== catalog.entries.length
  ) {
    return undefined;
  }

  const { version, entries } = catalog;
  const byId = new Map<string, { question: string; answer: string }>();
  const questions = new Set<string>();
  for (const entry of entries as readonly unknown[]) {
    if (
      !hasKeys(entry, ['id', 'question', 'answer']) ||
      typeof entry.id !== 'string' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id) ||
      !isCatalogText(entry.question) ||
      !isCatalogText(entry.answer) ||
      byId.has(entry.id) ||
      questions.has(entry.question)
    ) {
      return undefined;
    }
    byId.set(entry.id, { question: entry.question, answer: entry.answer });
    questions.add(entry.question);
  }

  let approved: Readonly<AuthorizedGuidance> | undefined;
  for (const record of records as readonly unknown[]) {
    if (
      !hasKeys(record, ['catalogVersion', 'entryId', 'purpose', 'contentSha256', 'decisions']) ||
      record.catalogVersion !== version ||
      typeof record.entryId !== 'string' ||
      record.purpose !== EXTERNAL_GUIDANCE_PURPOSE
    ) {
      return undefined;
    }
    const entry = byId.get(record.entryId);
    if (!entry) return undefined;
    byId.delete(record.entryId);
    const digestInput = JSON.stringify([
      'workphelo.product-guidance.approval.v1',
      version,
      record.entryId,
      entry.question,
      entry.answer,
      EXTERNAL_GUIDANCE_PURPOSE,
    ]);
    const digest = createHash('sha256').update(digestInput, 'utf8').digest('hex');
    const expiresAt = approvalExpiry(record.decisions, now, digest);
    if (record.contentSha256 !== digest || expiresAt === undefined) return undefined;
    if (expiresAt !== null && now < expiresAt && entry.question === submittedQuestion) {
      approved = Object.freeze({
        binding: Object.freeze({
          catalogVersion: version,
          entryId: record.entryId,
          purpose: EXTERNAL_GUIDANCE_PURPOSE,
          contentSha256: digest,
        }),
        expiresAtMs: expiresAt,
        input: Object.freeze(entry),
      });
    }
  }
  return approved;
}

/** Resolve one exact question to the approved server-owned content. */
export function buildApprovedGuidanceInput(
  submittedQuestion: string,
): Readonly<{ question: string; answer: string }> | undefined {
  return authorizeGuidance(submittedQuestion)?.input;
}
