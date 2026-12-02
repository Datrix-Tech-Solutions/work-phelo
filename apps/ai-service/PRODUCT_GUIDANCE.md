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

## Internal knowledge lookup

`lookupPublishedGuidance` in `src/guidance/guidance-lookup.ts` reads the current
validated in-app publication. It is an internal building block. Any future
request-facing caller must enforce trusted eligibility and authorization before
using it. The existing endpoint and panel continue to read the publication
directly.

The function accepts `{ by: 'id', value }` or `{ by: 'question', value }`.
IDs use the canonical ASCII syntax and are limited to 64 bytes. Questions are
limited to 256 UTF-8 bytes. Matching uses exact, case-sensitive equality.
Paraphrases, aliases, and changes in case or whitespace do not match.

- `matched` contains the verbatim answer and `source` with the stable entry
  `id`, canonical `question`, and `releaseVersion` from the same publication.
- `invalid_input` means the selector was malformed or exceeded its bounds.
- `no_match` means there was no exact published match, including an empty
  publication and selectors for draft or withdrawn entries.
- `ambiguous` means more than one published entry matched the selected field.
- `unavailable` means the validated publication could not be used or the
  serialized result exceeded 8,192 bytes.

Each match contains at most one answer, capped at 1,024 UTF-8 bytes by the
publication validator. Failure results contain only a status. An unavailable
source must never be interpreted as evidence that WorkPhelo lacks a capability.
A miss only describes what this publication can answer by exact lookup.

Lookup performs no conversation, tenant data, or inference operations. In-app
publication and retrieval grant no external disclosure rights. Phase 3 external
approval and Phase 4/5 execution controls still apply independently.

## Review and publish

1. Edit the in-app release in `src/guidance/guidance-catalog.ts` through the
   ordinary reviewed engineering PR process. Keep one record for each of the
   four stable IDs. The endpoint takes their exact questions and order from
   `workphelo-product-guidance-v1`. Keep the scripted demo answers separate.
2. Keep new wording in `draft` until an engineering reviewer checks the exact
   copy against current WorkPhelo behavior. Engineering reviewers are temporarily
   responsible for accuracy and for keeping tenant records and sensitive
   information out of the answers. The initial four revised answers are drafts.
3. In the reviewed change that publishes an answer, set its status to
   `published` and use a nonempty plain-text answer of at most 1024 UTF-8 bytes.
   Publication is independent for each entry. Draft entries can hold bounded
   text or a null answer. Withdrawn entries must have a null answer. Invalid
   records or a serialized response over 8192 bytes make the catalog unavailable.
4. Increment the in-app release version whenever published wording or visibility
   changes. Compare the proposed public entries with the previous release
   during review, including publication and withdrawal. Draft-only edits can
   keep the current version. Publish only through the normal authorized rollout
   and verify the deployed version and visible entries. When the last entry is
   withdrawn, the internal release still advances and the endpoint returns the
   empty response with a null version.

Formal Product approval is deferred. Engineering review grants in-app publication
only. It does not modify Phase 3's external approval manifest or grant Phase 4/5
execution authorization. A future Product policy can check the release version,
stable entry ID, and exact content digest before the existing response projection.
The endpoint and panel can keep their current contracts.

## Withdraw and roll back

Set the affected entry to `withdrawn`, clear its answer, advance the release
version, and roll out the reviewed change. Verify that each serving instance
omits the withdrawn entry. Withdrawal takes effect through the normal rollout.
An open browser panel may still display text it received earlier until it closes.

Before rolling back, compare the candidate artifact's public entries against
the current withdrawal exclusions. Use a revision that preserves every
withdrawal, or one that predates publication of those entries. If an older
artifact would restore withdrawn text, prepare a forward fix that carries the
exclusions. Release version and withdrawal history are checked during review
and rollout. An older artifact cannot discover later withdrawals at runtime.
There is no database rollback for this catalog.

## DEV acceptance after rollout approval

- Verify the deployed revision and readiness with `inferenceAvailable:false`.
- Open the panel through normal tenant sign-in. Verify the empty state before
  publication or the exact reviewed questions and answers after publication.
  Check close/reopen, logout, and tenant and identity changes.
- Verify that anonymous, revoked, and restricted sessions are denied, and that
  unsupported inputs do not reach the catalog. Check `Cache-Control: no-store`.
- Verify that eligibility still reports `inferenceAvailable:false`, conversation
  creation still returns 503, and the panel requests only the guidance catalog.
