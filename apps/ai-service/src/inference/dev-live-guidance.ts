import { createHash } from 'node:crypto';
import type { AuthorizedGuidance } from './approved-guidance-input';
import { PRODUCT_GUIDANCE_CATALOG } from './demo-guidance';
import { serializeOpenAiResponsesBody } from './openai-responses.adapter';

const purpose = 'external-product-guidance';
const catalogVersion = 'workphelo-product-guidance-v1';
const entryId = 'getting-started';
const contentSha256 = '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163';
const envelopeSha256 = 'e859923981276cf5036d572fed298f2d706faa9713bb88d41d9213ed65067aec';
export const DEV_LIVE_MAX_OUTPUT_TOKENS = 128;

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

/** The live DEV policy can narrow this allowlist, but cannot add or edit content. */
export function resolveDevLiveGuidance(
  submittedQuestion: string,
): Readonly<Omit<AuthorizedGuidance, 'expiresAtMs'> & { envelopeSha256: string }> | undefined {
  const { version, entries } = PRODUCT_GUIDANCE_CATALOG;
  if (version !== catalogVersion) return undefined;
  const candidates = entries.filter(
    (entry) => entry.id === entryId || entry.question === submittedQuestion,
  );
  if (candidates.length !== 1) return undefined;
  const [entry] = candidates;
  if (entry.id !== entryId || entry.question !== submittedQuestion) return undefined;

  const input = Object.freeze({ question: entry.question, answer: entry.answer });
  const tuple = JSON.stringify([
    'workphelo.product-guidance.approval.v1',
    catalogVersion,
    entryId,
    input.question,
    input.answer,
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
