import { createHash, verify, type KeyObject } from 'node:crypto';
import { OPENAI_RESPONSES_ENDPOINT, OPENAI_RESPONSES_MODEL } from '../openai-responses.adapter';

export interface OperatorProbeGrant {
  readonly issuer: string;
  readonly operatorId: string;
  readonly operationId: string;
  readonly policyRevision: number;
  readonly contentSha256: string;
  readonly envelopeSha256: string;
  readonly model: string;
  readonly destination: string;
  readonly project: string;
  readonly pricingRevision: string;
  readonly budgetMicros: number;
  readonly expiresAtMs: number;
  readonly activationExpiresAtMs: number;
}

const id = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const digest = /^[a-f0-9]{64}$/;

export function sha256(bytes: string) {
  return createHash('sha256').update(bytes, 'utf8').digest('hex');
}

export function grantMessage(grant: Readonly<OperatorProbeGrant>) {
  return JSON.stringify([
    'workphelo.operator-probe.grant.v2',
    'workphelo.operator-probe.relay',
    grant.issuer,
    grant.operatorId,
    grant.operationId,
    grant.policyRevision,
    grant.contentSha256,
    grant.envelopeSha256,
    grant.model,
    ['POST', grant.destination],
    grant.project,
    grant.pricingRevision,
    'USD',
    grant.budgetMicros,
    grant.expiresAtMs,
    grant.activationExpiresAtMs,
  ]);
}

export function verifyOperatorGrant(
  signature: string,
  grant: Readonly<OperatorProbeGrant>,
  issuer: Readonly<{ id: string; publicKey: KeyObject }>,
  trustedOperatorId: string,
  now: number,
): boolean {
  if (
    typeof signature !== 'string' ||
    !/^[A-Za-z0-9_-]{86}$/.test(signature) ||
    issuer.publicKey.type !== 'public' ||
    issuer.publicKey.asymmetricKeyType !== 'ed25519' ||
    grant.issuer !== issuer.id ||
    grant.operatorId !== trustedOperatorId ||
    grant.destination !== OPENAI_RESPONSES_ENDPOINT ||
    grant.model !== OPENAI_RESPONSES_MODEL ||
    ![
      grant.issuer,
      grant.operatorId,
      grant.operationId,
      grant.model,
      grant.project,
      grant.pricingRevision,
    ].every((value) => typeof value === 'string' && id.test(value)) ||
    ![grant.contentSha256, grant.envelopeSha256].every(
      (value) => typeof value === 'string' && digest.test(value),
    ) ||
    ![
      now,
      grant.policyRevision,
      grant.budgetMicros,
      grant.expiresAtMs,
      grant.activationExpiresAtMs,
    ].every((value) => Number.isSafeInteger(value) && value > 0) ||
    now >= grant.expiresAtMs ||
    grant.expiresAtMs > grant.activationExpiresAtMs
  )
    return false;

  const bytes = Buffer.from(signature, 'base64url');
  return (
    bytes.toString('base64url') === signature &&
    verify(null, Buffer.from(grantMessage(grant), 'utf8'), issuer.publicKey, bytes)
  );
}
