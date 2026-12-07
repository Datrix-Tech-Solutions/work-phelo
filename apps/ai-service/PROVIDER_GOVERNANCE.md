# Provider governance and outbound execution

Phase 4 supplies the unwired outbound coordinator. Phase 5 replaces its untyped
transport seam with a provider-independent adapter contract exercised by two
synthetic adapters and a simulated authority, ledger, and clock. DEV remains
eligibility-only and the existing local mock keeps its own interface.

## OpenAI Responses adapter

The OpenAI adapter is an unwired implementation of `ExternalInferenceAdapter`.
It uses Node's HTTP facilities with a pinned Responses endpoint and
`gpt-6-luna`, subject to project access and live API verification. Its
constructor takes an injected credential, a fixed question and answer, and
server-owned limits. It verifies the SHA-256 of the exact serialized request
against the approved digest. A future relay must independently authorize that
exact content and request framing before constructing the adapter.
Construction does not read environment variables or load credentials.

The adapter sends one foreground, non-streaming request with `store: false`,
no tools, no transcript, and a strict single-field JSON output schema.
It verifies that the selected model, input, and output budget match its
configuration. It enforces the supplied deadline and abort signal and bounds
the request and response bytes. Redirects, retries, and model fallback are
disabled. A completed adapter result is candidate text. The coordinator must
still verify it against the exact approved answer before returning it.

Usage totals must be nonnegative, within configured token bounds, and
internally consistent. Missing usage and provider cost remain explicitly
unknown. Estimates, usage, and cost do not settle a reservation. Validated
provider identifiers can reach only the optional reconciliation sink.
The adapter does not log credentials, request text, or response bodies.

The adapter is separate from these release decisions:

- **Live execution authorization** requires an approved operation, provider,
  model, exact request envelope, policy revision, and short activation window.
- **Durable relay and budget enforcement** require an atomic acknowledged
  attempt claim, a cost hold, a current-policy fence at egress, and independent
  reconciliation. A failed or uncertain call may still incur charges.
- **External Product Guidance approval** must independently authorize the exact
  catalog content. In-app publication grants no disclosure permission.
- **Authenticated DEV pilot** requires its own access and rollout approval
  after an operator-only probe. Conversation and mock restrictions still apply.
- **Production activation** requires separate sign-off and operational evidence.

The adapter tests use simulated HTTP. They do not establish project entitlement,
provider billing behavior, or the project's retention and residency settings.

## Authorization and submission

The coordinator accepts an opaque append grant and a cancellation signal. A future
trusted verifier must bind the grant to the current verified append, owner, exact
submitted question, proof deadline, and stable logical operation ID. It must verify
ownership and resolve the committed receipt before requesting a submission.
Derive the operation identity from the existing tenant, owner, operation, and
idempotency-key scope. It must survive new proofs, process restarts, policy
revisions, and changed input under the same key. Preserve the existing fingerprint
conflict behavior. The verifier in tests only recognizes explicitly issued fixture
capabilities.

Product approval and execution authorization are independent. The coordinator
resolves the question through the Product approval manifest and requires a current
execution decision for the exact catalog version, entry ID, purpose, and content
digest. It validates the policy's effective window, revision, provider, model,
pricing revision, and request limits. The authority supplies the externally held
current revision fence. Missing authorization, old revisions, policy outage, and
mismatched approval or adapter identity deny admission. Independently verify the
Product review author and exact attestation before publishing any outbound policy,
as described in [the demo handoff](INTERNAL_DEMO_HANDOFF.md).

After an acknowledged reservation, the coordinator rechecks Product approval and
the same execution policy at the simulated submission fence. A policy change
visible at that fence denies the attempt, even if the new policy would authorize
new work. This recheck leaves a race in a real deployment: revocation can commit
on another instance after the final policy read and before the first outbound
write. Before activation, the relay must fence stale submitters at actual egress
and order transport initiation with authoritative policy changes. It must also
signal revocation to in-flight calls. The tests model these signals and do not
establish atomic revocation across instances.

## Adapter selection and results

The server supplies the available adapters and the execution authority names one
provider and model in the execution policy using WorkPhelo-controlled IDs. A
future adapter maps those IDs to its approved upstream target. Resolve exactly
one matching adapter before reserving. A missing or duplicate match denies admission. Recheck the
matching adapter and its submit function at the submission fence along with the
policy revision, pricing revision, currency, limits, and Product binding. A
policy or adapter change denies that attempt. A newly approved selection applies
to new logical operations and leaves existing operation claims in force.

The immutable request gives the adapter the frozen catalog question and answer,
the selected model ID, output token limit, absolute deadline, and cancellation
signal. The question submitted by the caller only selects a catalog entry.
Transcripts, tenant records, browser metadata, and approval and ledger records
stay within WorkPhelo.

A successful adapter result carries candidate text and separate token usage and
cost fields. Each accounting field distinguishes reported data from unknown
data. An adapter must represent unavailable accounting explicitly. The
coordinator rejects malformed or missing fields, token counts outside the
reserved ceilings, and costs outside the reserved amount or declared policy
currency. Reported token counts and costs in currency millionths must be
nonnegative safe integers. An adapter that cannot make an exact conversion must
report the field as unknown. A reported zero requires actual reporting.

The coordinator copies validated accounting into an immutable internal result.
Even validated reported data is unverified. Reservation figures come from the
approved policy and ledger. Reconciliation requires independent evidence. The
coordinator leaves the claim and hold in place for every outcome. Failures
expose fixed codes, and the coordinator determines submission state.

## Reservations and deadlines

The ledger contract requires one durable, atomic claim before submission. In a
future implementation, the claim must record the logical operation, policy
revision, catalog binding, provider, model, pricing revision, request count,
input and output token maxima, currency, and worst-case cost in integer currency
millionths. Enforce global, tenant, and user request, token, and monetary
budgets and concurrency across replicas in that same decision. Use a verified
pricing schedule and tokenizer or a conservative proven input bound, including
provider request framing. The coordinator checks byte ceilings and reserves the
configured token maxima. It does not measure provider tokens, know provider
pricing, or enforce aggregate limits independently of the ledger.

A denied reservation, failed write, or lost acknowledgement yields no send.
In production, the ledger must admit at most one attempt per claimed operation
across crashes and lost responses. Record the claim outside the conversation
transaction before any provider side effect.

`NOT_SUBMITTED` means the coordinator did not invoke an adapter for this call.
It says nothing about an earlier attempt for the same operation or whether a
ledger write with a lost acknowledgement committed. `UNKNOWN` means the
coordinator invoked an adapter and cannot rule out a charge. Keep the full
worst-case hold and the logical operation claim through reconciliation. Neither
outcome triggers automatic resubmission. The coordinator never releases or
settles a reservation. Future reconciliation may release resources for a proven
non-submission while retaining the operation claim. A concurrency hold for an
uncertain submission needs a verified provider-side execution bound or
reconciliation before reuse.

Verify a provider-side hard spending ceiling wherever WorkPhelo cannot bound
every billable unit. The in-memory test ledger models the atomic claim contract.
It provides no durability, crash recovery, cross-instance enforcement, or
actual provider spending control.

The coordinator clips work to the verified request deadline, Product expiry,
execution expiry, and configured timeout. It propagates caller cancellation and
revocation. A future adapter must also bound connection, response headers,
and response body bytes before buffering. Disable redirects, automatic retries,
streaming, provider fallback, and model substitution. The initial pilot allows
a single attempted submission per logical operation. Reconcile an ambiguous
attempt before taking any follow-up action. Committed retries continue returning
their stored result.

The initial pilot accepts only the canonical, single-field JSON response
generated by serializing an object with an `answer` property equal to the exact
approved plain text. The coordinator returns the server-owned answer and
rejects any variation, extra field, duplicate key, or oversized body. It
returns fixed error codes and submission state without propagating diagnostics.
This output rule applies to the constrained pilot. Review any broader output
contract separately.

## Future relay requirements

Before activation, approve one provider account, endpoint, model, and region.
Record enforced data location, training opt-out, retention and deletion
terms, provider logging settings, subprocessors, incident handling, request
and token accounting, and the price schedule. Validate the provider-specific
controls before issuing a credential. Use a dedicated, least-privilege
credential managed by an approved secret store. Test rotation and emergency
revocation.

A dedicated relay must be the only component with provider credentials and
network access to the approved endpoint. Restrict egress and prevent stale
relay instances from initiating new requests. The execution revision,
revocations, budget, and attempt history must live outside application and relay
releases and survive rollback. Never use a cached allow decision. A disconnected
or stale submitter must fail closed. Verify cross-instance fencing, live
revocation, crash recovery, reconciliation, and independent egress closure in
an isolated environment before activation. The relay and these controls are
future infrastructure.

## Activation, emergency stop, and rollback

1. Start disabled. Record the approved release and policy revision, independent
   Product attestation, provider terms, spend and concurrency limits, and a
   bounded activation window. Require sign-off from Product, Security,
   Operations, and the budget owner. Verify that missing approval, stale
   revisions, and disabled execution each produce no outbound requests.
2. Enable only the named release and pinned policy for the approved window. Audit
   actor, time, policy revision, catalog binding, opaque operation ID, attempt
   outcome, and cost. Restrict access to accounting and reconciliation records.
   Keep request text, raw responses, credentials, and tenant records out of logs
   and traces.
3. For emergency stop, publish a higher-revision deny policy, stop new
   submissions at the relay, and signal cancellation for outstanding calls.
   Independently close provider egress or revoke the dedicated credential if
   the relay cannot be trusted to stop. Verify that no new submissions are
   admitted. Work already accepted by a provider can still complete or incur
   cost, so preserve and reconcile its holds.
4. Roll back with outbound execution disabled. Preserve the authorization
   revision fence, revocations, claims, spend ledger, and audit trail. Confirm
   that older code and policy cannot restore outbound access. A new activation
   requires a fresh authorization decision and verification. Reverting this
   unwired Phase 4 patch requires no data rollback.

## Operator-only probe foundation

The unwired operator probe reuses the outbound coordinator with a separate signed operator grant and a single-use PostgreSQL ledger. It requires the same independently approved external Product content and exact answer as conversation execution. See [operator probe database and dispatch procedure](ops/operator-probe/README.md) for the isolated SQL setup, grant issuance, ordering guarantee, audit and accounting rules, and prerequisites for any live egress. The verified handoff uses simulated transport. The adapter, Gateway, conversation runtime and existing deployment do not call this runner.
