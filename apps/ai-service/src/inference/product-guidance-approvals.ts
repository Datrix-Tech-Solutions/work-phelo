export const EXTERNAL_GUIDANCE_PURPOSE = 'external-product-guidance';

interface ReviewEvidence {
  readonly reviewerId: string;
  readonly decidedAt: string;
  readonly evidenceUrl: string;
  readonly reviewedContentSha256: string;
}

type ReviewDecision =
  | { readonly status: 'pending' }
  | (ReviewEvidence & { readonly status: 'approved'; readonly expiresAt: string })
  | (ReviewEvidence & { readonly status: 'rejected' | 'revoked' });

export interface ProductGuidanceApproval {
  readonly catalogVersion: string;
  readonly entryId: string;
  readonly purpose: typeof EXTERNAL_GUIDANCE_PURPOSE;
  readonly contentSha256: string;
  readonly decisions: readonly ReviewDecision[];
}

const catalogVersion = 'workphelo-product-guidance-v1';

function pending(entryId: string, contentSha256: string): ProductGuidanceApproval {
  return Object.freeze({
    catalogVersion,
    entryId,
    purpose: EXTERNAL_GUIDANCE_PURPOSE,
    contentSha256,
    decisions: Object.freeze([Object.freeze({ status: 'pending' as const })]),
  });
}

export const PRODUCT_GUIDANCE_APPROVALS: readonly ProductGuidanceApproval[] = Object.freeze([
  pending('demo-capabilities', '8b9815f9f04da6565669a9ebae2e0b1c4f220b6d6e5cd65f7eeb55b580d49abc'),
  Object.freeze({
    catalogVersion,
    entryId: 'getting-started',
    purpose: EXTERNAL_GUIDANCE_PURPOSE,
    contentSha256: '34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163',
    // Append a decision only after verifying genuine Product disclosure review evidence.
    decisions: Object.freeze([Object.freeze({ status: 'pending' as const })]),
  }),
  pending(
    'employee-records-and-access',
    'b7a2d0c33a80ad84c2ca7ebacecea3df1b2da103a15b95c2e7c3e505f143e97a',
  ),
  pending(
    'conversation-privacy',
    '504359a47c9a9aaa6a29a72fba46953f980ec385bf5fd6349f77f28b15c35032',
  ),
]);
