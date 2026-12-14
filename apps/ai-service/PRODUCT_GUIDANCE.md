# WorkPhelo Product Guidance

Eligible, authenticated users can open Product Guidance in the tenant navigation.
Gateway checks current Auth state and AI verifies the signed Gateway identity
using the same boundary as eligibility. The panel lists up to four published,
plain-text answers in canonical order. Selecting a question displays its answer
in the browser.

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

The internal canonical catalog version identifies the stable IDs, exact
questions, and their order in `src/guidance/guidance-questions.ts`. The release
binds to that version through `sourceCatalogVersion`. The public publication
version identifies the visible answers and is the version returned by the API
and used for lookup attribution. The canonical source is independent of the
scripted-demo catalog and Phase 3 external approvals.

Stage 1 expands the source to 16 questions in
`workphelo-in-app-guidance-catalog-v2`. All 12 additions are drafts. The two
existing published answers and the public `workphelo-in-app-guidance-v2`
response are unchanged.

1. Update the canonical version when IDs, exact questions, or their order
   change. Update `sourceCatalogVersion` and keep one release record per
   canonical ID in `src/guidance/guidance-catalog.ts`. Keep IDs and exact
   questions unique. Preserve existing IDs and order when appending new topics.
2. Keep new wording in `draft` until an engineering reviewer checks the exact
   copy against current WorkPhelo behavior. Engineering reviewers are temporarily
   responsible for accuracy and for keeping tenant records and sensitive
   information out of the answers. Publication requires separate authorization.
3. In the reviewed change that publishes an answer, set its status to
   `published` and use a nonempty plain-text answer of at most 1024 UTF-8 bytes.
   Publication is independent for each entry. Draft entries can hold bounded
   text or a null answer. Withdrawn entries must have a null answer. Invalid
   canonical or release data, more than four published entries, or a serialized
   response over 8192 bytes make the whole publication unavailable.
4. Increment the in-app release version whenever published wording or visibility
   changes. Compare the proposed public entries with the previous release
   during review, including publication and withdrawal. A draft-only change
   can advance the canonical version while keeping the public version if the
   public response stays byte-for-byte identical. Before publishing a new
   question, update the Gateway OpenAPI question schema. Publish only through
   the normal authorized rollout and verify the deployed version and visible
   entries. When the last entry is withdrawn, the public release version in
   source still advances and the endpoint returns the empty response with a
   null version.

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

## DEV HR and Leave chat guidance

The Leave starter uses the exact published v3 “How do I request leave for
myself?” answer. The three follow-ups use
`workphelo-dev-contextual-guidance-v2`. Each has source references, a content
digest and a fixed Responses envelope digest in the live guidance catalog.
Existing published guidance and the earlier DEV chat pins keep their versions
and exact bytes. The hosted policy must explicitly select each pin.

| Workflow         | Verified application behavior                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Employee records | In HR → Employees, “Add Employee” requires employee creation access. “Give this employee system access” is optional and requires user invitation access. An HR record can exist without a sign-in account. Existing-account changes use the employee access lifecycle with its own permissions. The existing Employee records and system access topic covers these boundaries.     |
| Request leave    | The HR dashboard exposes “Request Leave” and the form uses “Submit Request”. The signed-in user needs a linked employee profile, request-leave access and a leave type available to them. Use “My Leave” to check status. The form has document validation, but guidance refers users to HR for required files because file selection alone does not establish a saved attachment. |
| Check balances   | HR → Profile → Leave Balances uses the signed-in employee’s own data and requires own-leave read access. Entitlement depends on the employer’s configuration and employee eligibility. The assistant explains where to look.                                                                                                                                                       |
| Review requests  | HR → Leave Requests opens a pending request. Company administrators or users with approval access can choose “Approve” or “Reject” and confirm. Approval requires a recorded supporting document where the leave type requires it. Manager notification alone supplies no approval permission.                                                                                     |
| Cancel leave     | From HR home → My Leave, use “Cancel” then “Cancel Request” for your own pending request. The backend checks ownership, pending status and request permission. Ask HR about changes to approved leave.                                                                                                                                                                             |

The three follow-ups require a completed turn in the Leave topic. The starter
can switch from any approved topic. Chat checks exact server-owned questions
and forwards only the canonical question and its generic reference facts in the
existing fixed request envelope. It has no access to actual employee records,
leave balances, supporting files or prior message text for provider input.
Unsupported questions stay local or receive the existing safe rejection.
The actual eligibility, approval authority and outcomes remain in the HR module.

## DEV Time Sheet and Attendance chat guidance

The two starters and six contextual follow-ups use
`workphelo-dev-contextual-guidance-v3`. The reviewed DEV catalog records each
exact question, reference facts, source, permission boundary and envelope digest.
The public in-app publication and the 15 prior DEV pins retain their exact bytes.

| Workflow                        | Verified application behavior                                                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual time logging             | HR → Time Sheet → Dashboard → **Add Time** saves time for a project and activity available to the linked employee. **Timesheets** opens by default in the employee's own view. Other employees' entries require broader access.                                                   |
| Submission and editing          | **Submit Timesheet** sends saved time for review using the workspace's approval frequency. Pending and approved entries are protected from edits. Rejection releases those entries for editing and resubmission, subject to day locks. Authorized reviewers act in **Approvals**. |
| Attendance                      | HR → **Time Clock** opens the Time Management screen. The employee **My Time** tab has **Clock In**, **Clock Out**, and **Attendance History**. The separate **Records** view requires attendance read access and remains server-scoped.                                          |
| Missed clock-out and correction | Employees can use **Report Missed Entry**. An authorized reviewer decides in **Corrections** and an approval updates the attendance record. The repository has a stale-session closing method without a verified scheduler, so guidance makes no automatic clock-out promise.     |

Only exact, pinned questions are sent with their matching generic reference facts.
Follow-ups stay in their own topic and require a completed turn there. No personal
hours, attendance timestamps, absences, employee identity, payroll or prior
message text is sent. Use HR to see or correct actual records.

## DEV Accounting chat guidance

The Accounting Setup, Journals, and Financial Reports topics add three starters
and five contextual follow-ups under `workphelo-dev-contextual-guidance-v4`.
The catalog records exact questions, generic reference facts, source files,
permissions, and the content and provider envelope digests. The public in-app
publication and the 23 prior DEV pins keep their exact bytes.

| Workflow                             | Verified application behavior and limits                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart of Accounts                    | **Templates** previews a system chart and links to custom import. **Create Account** requires account create access. Account types are Asset, Liability, Equity, Revenue, and Expense. Classifications and groups organize the chart. Account cash-flow overrides take precedence over the group, classification, and default treatment. Edit access is required.                                                                             |
| Entities and transaction rules       | **Entities** and **Settings → Transaction Types** are implemented with separate create/edit permissions. Transaction rules and account scopes depend on the selected type. The **Transactions** list consolidates multiple source workflows. Guidance for configuring rules, recording source transactions, or handling source-specific rejections is deferred.                                                                               |
| Manual journals and opening balances | **Journal Entries → New Entry** supports **Standard** and **Opening Balance Entry** among other types. The opening-entry form restricts account choices to balance sheet classes. **Submit for Review** creates a balanced draft. Posting requires permission and an open fiscal period. Eligible posted manual journals can be edited or reversed with the appropriate permission. Source-generated transactions follow their own workflows. |
| Reports                              | **Financial Reports → Trial Balance** requires an as-at date and supports an include-zero-balances option, **Generate**, and PDF or CSV. **Chart of Accounts → Ledger Activity** shows one account’s posted activity. The backend also implements general ledger, income statement, balance sheet and cash-flow reports under ledger read access.                                                                                             |

Follow-ups require a completed turn in the same topic. The authorized DEV
provider body receives only the exact catalog question and its reviewed generic
reference, plus the fixed provider configuration. Balances, journal lines,
invoices, bank details, tenant IDs, and prior turns stay inside WorkPhelo.
For actual figures, tax treatment, posting decisions or approval status, use
the Accounting module with the appropriate access or contact the accountant.

## DEV Receivables and Payables chat guidance

The two trade topics add two starters and four follow-ups under
`workphelo-dev-contextual-guidance-v5`. The existing 31 DEV pins and public
catalog retain their exact request bytes. The persistent policy remains bounded
at 37 entries and 5 KiB. Time-bound policies retain the 4 KiB and four-entry
limits. The global spending cap and principal limits retain their existing
rules.

| Workflow           | Verified behavior and scope                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer invoices  | The Receivables dashboard panel opens **Invoices** and **New Invoice**. **Save as Draft** and **Submit for Approval** both create a draft. A user with posting access can post it or reject it with a reason. A rejected draft is never posted. The reviewed how-to covers manual invoices.                                                    |
| Supplier bills     | The Payables dashboard panel opens **Bills** and **New Bill**. The shared form creates a draft. Users with Payables posting access post the draft. The bill has no separate approved or rejected state. A payment request has its own lifecycle.                                                                                               |
| Direct settlements | **Transactions** offers **Receive Payment** for an eligible posted invoice and **Make Payment** for an eligible posted bill. The form creates, posts and allocates the settlement in separate steps. Check the WorkPhelo record if the workflow stops partway. The backend checks permission, counterparty, currency, and outstanding amounts. |
| Other corrections  | Credit notes, allocation reversal, settlement reversal, and void or restore flows exist. Their controls depend on document status, source, permission, and fiscal period. Credit-note application, source workflows, and correction advice are deferred from this release.                                                                     |
| Aging              | **Financial Reports → Aged Receivable** and **Aged Payable** show outstanding posted items by party and currency as at the selected date. Aging uses due dates. Statements and balances exist in Accounting and require the appropriate read permission.                                                                                       |

Each new entry references implementation and declares UI evidence markers and
backend permission names. Tests check those markers, source files, unique IDs
and questions, and reachability of every topic. Changes to the workflow still
need a source review. The markers are change detectors and do not prove that a
screen is reachable for every role. Content versions and the environment
allowlist still require two independent updates, because the latter restricts
which reviewed guidance can reach the provider.

The provider receives only the exact reviewed question and its fixed generic
facts. Guidance has no paths to read financial records or invoke ERP actions.

### Reviewed DEV question aliases

The contextual DEV pilot accepts the whole reviewed phrases below. For inputs
up to 256 ASCII characters, it compares case-insensitively, collapses spaces and
tabs, and permits one optional terminal period or question mark. It preserves
all words, digits, and internal punctuation. Newlines, changes to internal
clauses, unsupported languages, and ambiguous normalized matches are denied.
Exact reviewed phrases remain available. It applies
the same signed request, principal, policy pin, and completed-topic checks as for
the corresponding canonical question. Attendance history requires an active
Time Clock topic.

| Accepted phrasing                        | Canonical entry ID                   |
| ---------------------------------------- | ------------------------------------ |
| Where should I start with WorkPhelo?     | `getting-started`                    |
| Show me how to request leave.            | `hr-request-leave`                   |
| How do I record my working hours?        | `hr-log-own-timesheet`               |
| Where do I clock in and out?             | `hr-clock-in-and-out`                |
| How can I view my attendance history?    | `hr-view-own-attendance-history`     |
| Where do I set up the chart of accounts? | `accounting-set-up-chart`            |
| Where do I create an invoice?            | `accounting-create-customer-invoice` |
| Where do I enter a supplier bill?        | `accounting-create-supplier-bill`    |

| I want to request some leave. How do I do it? | `hr-request-leave` |
| Where can I create an invoice? | `accounting-create-customer-invoice` |
| Can you show me how to record my working hours? | `hr-log-own-timesheet` |
| Where can I enter a supplier bill? | `accounting-create-supplier-bill` |
| Where do I check my attendance history? | `hr-view-own-attendance-history` |
| How can I set up my chart of accounts? | `accounting-set-up-chart` |

Eligibility can include `livePilot.aliases` for pins available to the signed-in
principal and advertises the comparison rule as `livePilot.normalization`.
Earlier browser releases can continue to use exact suggestions. The chat composer shows the resolved canonical suggestion and keeps
the suggestion selector available. The server independently validates browser
submissions. Unrecognized text, private-data questions, action requests, and
combined or negated questions remain blocked.

The Gateway validates request framing, authentication, and current membership
before signing the submitted text. The AI service validates the proof and
matches the whole phrase locally before any provider reservation or dispatch.
Signed requests and idempotency bind the exact submitted text. The saved turn
and provider envelope use the canonical question. The provider receives the
existing fixed question and generic reference facts with the same serialized
bytes and digest. Adding an alias does not add a disclosure approval or change
the persistent policy or cumulative budget. The internal in-app guidance lookup
continues to require an exact canonical ID or question.

The evaluation in `dev-live-guidance.spec.ts` checks the canonical catalog,
prior aliases, new wording, Unicode and formatting boundaries, ambiguous keys,
and private-data, action, injection, negation, and compound requests. The signed
integration suite checks context, policy and ownership limits and verifies the
serialized body received by the mock provider. Inputs such as “Help me record
my working hours” and “I need to create a supplier bill” stay unsupported
because they can ask the assistant to perform the work.
