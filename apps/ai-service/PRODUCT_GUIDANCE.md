# WorkPhelo Product Guidance

Eligible, authenticated users can open Product Guidance in the tenant navigation.
Gateway checks current Auth state and AI verifies the signed Gateway identity
using the same boundary as eligibility. The panel lists published, plain-text
answers to four fixed catalog questions. Selecting a question displays its
answer in the browser.

`GET /api/v1/ai/guidance` accepts no query, body, or idempotency key. The
response is `{ version, entries: [{ id, question, answer }] }` in source catalog
order. When nothing is published the response is `{ version: null, entries: [] }`.
Responses use `Cache-Control: no-store`. The endpoint does not use conversation
persistence, business-record APIs, mock generation, or external inference.

## Review and publish

1. Start with the four stable IDs and exact questions from
   `workphelo-product-guidance-v1`. Draft the in-app answers in the release
   record in `src/guidance/guidance-catalog.ts`. Check each claim against
   the WorkPhelo functionality available to the intended users. Keep copy
   generic, plain text, and within 1024 UTF-8 bytes per answer. Keep the scripted
   demo answers separate. The initial in-app release has four pending entries
   with no answers or review evidence.
2. Use the release's `guidanceContentDigest` computation for each draft. The
   SHA-256 input is the UTF-8 JSON serialization of the array
   `["in-app-product-guidance", releaseVersion, sourceCatalogVersion, entryId, question, answer]`,
   in that exact order. Record the supporting WorkPhelo source in the review.
   An authorized Product reviewer must attest to the exact entry, digest, and
   expiry in an identifiable GitHub review on the draft.
3. Independently verify the reviewer has Product authority, the numeric
   GitHub reviewer ID and UTC decision timestamp belong to that review, and
   the permanent review link attests to the exact digest and expiry. Add
   `approved` after `pending` with the real reviewer ID, review URL, UTC
   decision time and expiry (both with milliseconds), and reviewed digest.
   Do not publish from a generic pull request link or an unverified review.
   Runtime checks the record and digest locally. It does not contact GitHub
   or establish the reviewer's authority.
4. Publish entries independently. Keep unreviewed entries pending or record
   their rejection. Approval applies during `decidedAt <= now < expiresAt`.
   Rejected, expired, revoked, and malformed or contradictory histories
   withhold the affected entry. Invalid release structure or a response over
   8192 bytes makes the endpoint unavailable.
5. Once text has been reviewed, changing it requires a new in-app release
   version. Review the new release bindings for all entries it will publish.
   Reviews may be added entry by entry to the same version without modifying
   already-reviewed text. In-app approval never updates Phase 3's external
   approval manifest or grants Phase 4/5 execution authorization.

## Withdraw and roll back

Add a `revoked` decision with verifiable evidence after the existing approval
and roll out the withdrawal through the normal release process. Verify that
every serving instance omits the withdrawn entry. Normal release withdrawal
does not provide an instantaneous emergency kill switch. An already open
browser panel can retain its current plain-text response until it closes.

Before rolling back, check the rollback artifact against all current
withdrawals. Use an artifact that carries those exclusions or predates
publication. If neither is available, prepare a new release that withholds the
withdrawn entries. Do not redeploy an artifact that republishes withdrawn
content. No database rollback is required.

## DEV acceptance after rollout approval

- Verify the deployed revision and readiness with `inferenceAvailable:false`.
- Open the panel through normal tenant sign-in. Verify the empty state before
  publication or the exact approved questions and answers after publication.
  Check close/reopen, logout, and tenant and identity changes.
- Verify that anonymous, revoked, and restricted sessions are denied, and that
  unsupported inputs do not reach the catalog. Check `Cache-Control: no-store`.
- Verify that eligibility still reports `inferenceAvailable:false`, conversation
  creation still returns 503, and the panel requests only the guidance catalog.
