import { createHash } from 'node:crypto';
import { matchesDevPilotEnvelope } from './dev-live-pilot.service';
import { resolveDevLiveGuidance } from './dev-live-guidance';
import { PRODUCT_GUIDANCE_CATALOG } from './demo-guidance';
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

  it('rejects other catalog entries, edits and arbitrary text', () => {
    for (const entry of PRODUCT_GUIDANCE_CATALOG.entries.filter(
      ({ id }) => id !== 'getting-started',
    )) {
      expect(resolveDevLiveGuidance(entry.question)).toBeUndefined();
    }
    expect(resolveDevLiveGuidance(question + ' ')).toBeUndefined();
    expect(resolveDevLiveGuidance('Tell me about my tenant')).toBeUndefined();
  });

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
