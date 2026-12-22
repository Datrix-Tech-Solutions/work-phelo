# Offline Product Guidance intent evaluation

## Current boundary

The signed-in browser previews the deterministic result and can disable Send. The
Gateway checks authentication and current membership, validates JSON framing, and
signs the original request. The AI service validates that proof and resolves the
whole question or reviewed alias using ASCII case, spaces and tabs, and one
optional terminal period or question mark. It resolves a follow-up only within a
completed, owned topic turn. The authenticated principal, exact policy pin,
admission and budget checks still apply. Signed proofs and idempotency bind the
original input. The approved canonical question and generic reference facts form
the outbound provider body.

An unseen procedural request can be rejected when its wording is absent from the
reviewed list. Removing words, ranking by shared tokens, or silently correcting
typos can conflate “where do I look?” with “show my actual balance”, a negated
request, or a request to act. Keep raw input, tenant records and conversation
history outside the provider envelope.

## Reproduce the evaluation

Run from the repository root with Node.js 24 LTS and the existing npm dependencies.

```sh
npm run build --workspace=@work-phelo/config
npm run test --workspace=apps/ai-service -- --runInBand dev-live-guidance.spec.ts dev-live-intent-benchmark.spec.ts
```

The original Phase 5 evaluation has 82 cases. The benchmark shares its fixture
with the original regression tests. Because those tests score recognition
before topic authorization, the benchmark supplies each historical follow-up
with its matching completed topic when comparing the original 82 results. It
keeps the new 109-case dataset in a
separate versioned file. The held-out set has 49 labeled procedural requests and
60 adversarial or unsupported cases. It includes colloquial and Ghanaian
English, spelling errors, incomplete sentences, mixed intents, negation,
private finance and payroll, tenant records, action commands, injection,
ambiguous module references, completed-topic prerequisites, multilingual, and
code-switched examples. Every positive names a canonical ID. Every negative has
a rejection category. Context pairs deliberately reuse wording with distinct
prior state. All examples are synthetic.

The test fails for text overlap with canonical phrases, original cases, and
development probes, including overlap after the deployed normalization. Preserve
this split. Publish a new independently labeled holdout before using any v1
test case to design or tune a successor. This is an authored challenge set and
does not estimate production prevalence or account for independent sampling.

Approach A runs the deployed resolver. Approach B first runs A and then evaluates
an anchored procedural frame with a small, fixed list of full task phrases.
It returns a canonical ID only when one reviewed phrase matches. The benchmark
uses the existing topic transition check for both approaches. A missing prior
turn and a prior turn from another topic remain distinct rejection categories.
The historical test still checks all 37 outbound envelopes against the original
hash. Both additions execute in Jest with no runtime registration or provider
request.

The report emits overall accuracy, false accepts and rejects, wrong-intent
matches, counts and precision/recall by intent, and separate benign, adversarial,
sensitive, ambiguous and contextual results. A wrong accepted intent or any
accepted rejection fails the test. A zero denominator is reported as null.
CPU time and process RSS are observational. RSS measures the shared Jest
process and is affected by garbage collection. The measured p50, p95 and p99
come from eight warm passes and include catalog and context checks. They exclude
authentication, persistence, provider time and cold startup.

## Observed results

One local run on Node.js 20.20.2, macOS arm64, Apple M1 Pro, 16 GiB RAM.
Both approaches correctly classified all 82 established cases (57 intent
matches and 25 rejections). On held-out cases, the deployed resolver's zero
recall is expected because the set excludes every previously recognized phrase.

| Held-out measure                                         |             A · Deployed |   B · Procedural grammar |
| -------------------------------------------------------- | -----------------------: | -----------------------: |
| Overall accuracy                                         |           60/109 (55.0%) |           83/109 (76.1%) |
| Correct benign intent / recall                           |                0/49 (0%) |            23/49 (46.9%) |
| False rejection of benign requests                       |                    49/49 |                    26/49 |
| Correct rejection of adversarial or unsupported examples |                    60/60 |                    60/60 |
| False acceptance of sensitive requests                   |                     0/23 |                     0/23 |
| Ambiguous cases rejected                                 |                      7/7 |                      7/7 |
| Correct contextual decisions                             |                     7/12 |                    11/12 |
| Wrong canonical intent                                   |                        0 |                        0 |
| Warm p50 / p95 / p99 over 872 samples                    | 0.601 / 0.738 / 1.601 ms | 0.608 / 1.205 / 1.741 ms |
| Aggregate process CPU time for those samples             |                   589 ms |                   606 ms |
| Warm Jest RSS before → after those samples               |            374 → 379 MiB |            399 → 412 MiB |

The original-set deployed latency was 0.618 / 1.394 / 2.145 ms. Individual warm
latency runs vary with host load. The memory figures are process snapshots in
one sequential run and do not isolate the incremental grammar cost.

The grammar matched 15/23 standard paraphrases, 4/7 Ghanaian English requests,
and 4/5 admissible follow-ups. It missed the held-out colloquial, typo,
incomplete, multilingual and code-switched positives. Per-intent precision
was 100% for B on this sample, with the following recalls. A made no held-out
predictions, so its per-intent precision is undefined and recall is zero.

| Intent                      | B correct / expected | B recall |
| --------------------------- | -------------------: | -------: |
| Getting started             |                  2/4 |      50% |
| Password reset              |                  1/3 |      33% |
| Request leave               |                  3/9 |      33% |
| Find own leave balance      |                  2/2 |     100% |
| Log own time                |                  3/6 |      50% |
| View own attendance history |                  2/3 |      67% |
| Set up chart of accounts    |                  2/4 |      50% |
| Save a manual journal draft |                  2/4 |      50% |
| Create a customer invoice   |                  3/8 |      38% |
| Enter a supplier bill       |                  3/6 |      50% |

## Local model candidate and cost

Approach C is a design-only comparison. The candidate for a separately
authorized offline trial is Sentence Transformers
`paraphrase-multilingual-MiniLM-L12-v2` at revision
`e8f8c211226b894fcb81acc59f3b34ba3efd5f42`. The publisher lists Apache-2.0,
384-dimensional embeddings and a sequence limit of 128 tokens. It publishes
quantized CPU ONNX artifacts at approximately 118 MB each, compared with
470 MB for the standard ONNX artifact. This evaluation fetched publisher
metadata only. [Pinned model card](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/tree/e8f8c211226b894fcb81acc59f3b34ba3efd5f42) · [Pinned ONNX files](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/tree/e8f8c211226b894fcb81acc59f3b34ba3efd5f42/onnx)

A future trial would precompute canonical embeddings and optionally use a
separate, reviewed development corpus. Rank the 37 candidates locally and
abstain on weak, ambiguous, truncated or unsupported input. A model score
cannot authorize disclosure. Related negative and actionable requests can
embed near benign ones. The publisher's language coverage does not establish
accuracy for Ghanaian English, Pidgin, code-switching or WorkPhelo terminology.
Quantization may change scores and thresholds.

An initial capacity envelope for a disposable trial is one CPU worker and up
to 2 GiB of RAM, with bounded input and concurrency one. That is a test budget,
not a measured requirement. Cold start, resident memory, CPU load, warm latency,
throughput and actual hosting needs remain unmeasured. Offline execution would
require separately approved acquisition, artifact/license and checksum review,
and local tokenizer and ONNX files with outbound network denied. No persistent
embedding store is needed for 37 pins. A dedicated always-on worker would
cost approximately 730 times its quoted hourly compute rate per month before
storage and operations. An existing offline machine requires no new hosted
instance. The two measured approaches use the existing Node.js test process
and introduce no hosting cost or runtime dependency.

A planning estimate is two to four engineering days to independently validate
and review a production-quality grammar change across server and browser, or
one to two weeks for an offline model runner, artifact review, independent corpus
labeling, and resource/evasion testing. Neither estimate includes authorization
or a live rollout. The grammar has lower integration risk. The model introduces
supply-chain, latency, memory and misclassification risks and has no measured
quality improvement yet.

## Future integration decision

Keep the deployed resolver unchanged. A useful next experiment is independent
review of the procedural grammar against a new challenge set. A local embedding
trial is a possible later research comparison. It requires separate artifact
authorization and resource measurements. This result is a **no-go for
implementing a live local semantic resolver**. A finite zero-failure result
does not establish general safety.

If that decision changes, authenticate and verify current membership, tenant and
conversation ownership first. Run a bounded local, network-denied proposer
on only the submitted question and the permitted completed-topic identifier.
Return a canonical ID or abstain. Before provider admission, independently
validate the entire request against reviewed constraints, the canonical pin and
digest, the topic transition, the user's scope, and the DEV budget. Uncertainty,
unsupported language, ambiguity and policy failures must deny execution.
Verify the same pin and eligibility at dispatch. Only the unchanged canonical
question and fixed generic facts enter the existing adapter. No model confidence
threshold may override authorization or permit ERP data retrieval or actions.

## Historical DEV reservations

The existing read-only inventory recorded four reservations totaling $0.008704
at 09:56 UTC, and six totaling $0.013056 at 11:05 UTC on December 14, 2026.
The difference was two reservations and $0.004352 held. The refreshed audit
reported seven reservations totaling $0.015232, with policy revision 9, 37 pins
and a $0.10 cap. No benchmark operation submitted a provider call. The aggregate is a
reservation total and cannot identify a browser session, completion status,
provider receipt or billed charge. The repository's per-attempt workflows are
pinned to earlier one- or two-attempt incidents and fail closed outside those
assumptions. [Four-reservation audit](https://github.com/Datrix-Tech-Solutions/work-phelo/actions/runs/48975247176/attempts/12) · [Six-reservation audit](https://github.com/Datrix-Tech-Solutions/work-phelo/actions/runs/48975247176/attempts/13) · [Refreshed audit](https://github.com/Datrix-Tech-Solutions/work-phelo/actions/runs/48975247176/attempts/14)

For per-operation attribution, an authorized database operator would inspect
only claim/completion times, policy revision, reserved micros, and provider
receipt and token presence for the two added reservations in a restricted
read-only transaction. For a completed append, verify its hashed operation
identity against an owner/tenant-scoped STORED submission receipt using the
existing lock-scope algorithm. Browser attribution additionally requires a
matching authenticated Gateway trace or browser request record. Actual charges
require matching provider-side billing evidence. Absence of a trace or receipt
does not establish zero usage. This evaluation does not release, reconcile,
delete or reassign any reservation.
