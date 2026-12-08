# Minimal DEV AI eligibility deployment

## Scope

Adds AI to the restored historical DEV pipeline without changing its deployment
framework. Baseline inspected: `13ce1dad85d6215215efd705413597d1852bbdd2`.
The non-AI deployment reference remains
`64b410cd2b0a52c727bd15b490b1a9e7fc2da061`.

The existing workflow detects/builds AI with `apps/ai-service/Dockerfile` and its
normal SHA and `dev` tags. Filters include AI source, shared packages/manifests,
TypeScript configuration and AI integration files. The initial integration changes
Compose, the deployment script and workflow, so AI is selected for its first build.
Gateway also rebuilds for the script/Compose integration changes. No comparison
baseline, concurrency, deployment job, Environment policy or approval gate changes.

AI resolves its image through the existing `resolve_image_ref` helper and the host
Compose env, exactly like other services. Adoption requires a SHA-tagged AI image;
an absent inventory plus an unselected AI build fails instead of adopting `:dev`.
Unchanged AI images use the existing host reference. SHA tags are not digest-level
immutability. No successful-run artifact, new image planner, host lock, staging
scheme or release authorization variable is introduced.

## Container and configuration

`ai-service` joins `workphelo-dev-network`, exposes internal port `4011`, has no
host-published port and uses generated `apps/ai-service/.env.dev`. It needs no
database, Redis, RabbitMQ or other startup dependency. Gateway does not depend on
AI health for startup; existing ERP services remain independent of AI availability.

AI receives:

```dotenv
NODE_ENV=production
AI_SERVICE_PORT=4011
AI_PROVIDER=mock
AI_POLICY_VERSION=dev-eligibility-v1
AI_AUTHENTICATED_ROUTES_ENABLED=true
AI_ENABLED=false
AI_MOCK_ENABLED=false
AI_INTERNAL_DEMO_ENABLED=false
AI_PERSISTENCE_ENABLED=false
AI_MESSAGE_ENCRYPTION_ENABLED=false
AI_MESSAGE_OPERATIONS_ENABLED=false
AI_REQUEST_VERIFICATION_ENABLED=false
AI_CONVERSATION_HTTP_ENABLED=false
AI_RESOURCE_SAFEGUARDS_ENABLED=false
AI_RETENTION_CLEANUP_ENABLED=false
AI_RETENTION_SCHEDULER_ENABLED=false
```

`JWT_SECRET` is supplied from the same existing secret used by Auth and Gateway;
no independent AI secret is created. Do not print its value. The current parser
requires `AI_POLICY_VERSION` as well as the explicitly listed flags. All other
settings use parser defaults. There are no provider keys, database URLs, Redis
credentials, request-signing keys or encryption/fingerprint keyrings in AI's env.

Gateway receives `AI_SERVICE_URL=http://ai-service:4011` and explicitly disables
`AI_REQUEST_SIGNING_ENABLED`, `AI_RESOURCE_SAFEGUARDS_ENABLED` and
`AI_INTERNAL_DEMO_ENABLED`. This disables conversation execution signing, not
the existing trusted Gateway identity assertion required for eligibility.
Auth current-state lookup, JWT verification and bound identity assertions remain
mandatory. Restricted/careers sessions remain excluded.

Before rollout the existing script pulls/reuses the image and invokes AI's actual
configuration parser in a network-disabled container. It verifies authenticated
routes are enabled and every other parsed `_ENABLED` flag is false. Compose checks
`/api/ready`; deployment waits for AI health and probes `/api/health` and
`/api/ready` internally. No new public AI listener or inference endpoint is added.

## Historical behavior and risks retained

The existing implicit paths-filter baseline, `cancel-in-progress: true`, shared
SSH asset directory, host-based image reuse/fallback and Compose execution remain.
The default branch is `main`; implicit comparison can select more services than
intended. Failed/cancelled deployments retain their historical recovery limitations.
This PR deliberately does not redesign those behaviors or add a deployment gate.

Original non-AI migration and Auth/HR seed blocks are unchanged byte-for-byte.
Routine DEV deployment still attempts migrations for Auth, HR, Notification,
Subscription, Marketing, Reinsurance, Accounting and Inventory. Subscription's
migration failure remains ignored. Auth seed can update administrator password/status,
permissions and demo tenant state; HR seed upserts demo departments/employees and
Auth linkage, with failure nonfatal. Existing Auth startup backfill is unchanged.
Successful SQL and partial seed effects are not automatically rolled back if later
deployment fails. AI migrations/seeds/reconciliation are entirely excluded.

Local isolated tests do not prove current shared-DEV migration or seed safety.
No live DEV data/history or configured credential values were inspected for this
feature. Review existing database effects before merging into automatic deployment.
No PROD deployment wiring or business-service implementation is changed.

## Post-deployment acceptance (not executed by this PR)

1. Confirm the build includes AI and Gateway, the expected SHA-tagged AI image is
   selected, and `ai-service` is healthy without a host port or DB/Redis credentials.
2. Confirm Gateway and existing ERP health/login remain healthy. Inspect internal
   AI `/api/health` and `/api/ready`; readiness must report `inferenceAvailable:false`.
3. Log in normally as an active, fully authenticated tenant user and request
   `GET /api/v1/ai/eligibility` with the access cookie or Bearer token. Expect:

```json
{ "eligible": true, "inferenceAvailable": false }
```

4. Confirm unauthenticated requests return 401, careers sessions are denied,
   revoked/current-state-rejected sessions fail closed, and direct forged headers
   cannot establish AI identity. Never manufacture internal signing headers.
5. Conversation creation must remain 503; no mock reply, persistence, admission,
   cleanup or inference executes. Gateway Swagger remains `/api/v1/ai/docs` and
   `/api/v1/ai/docs-json`; docs availability alone does not prove the upstream works.

This integration does not authorize conversation/demo activation, AI migrations,
shared reconciliation or external inference. Do not deploy from the feature branch.

## Optional live conversation pilot

The normal deployment remains eligibility-only. The DEV web build uses its existing DEV API URL to select the authenticated client. When the backend reports no authorized chat capability, the panel shows unavailable. It does not fall back to browser fixtures on DEV. Production-mode processes keep their original conversation and signing prohibitions.

### Separate activation approval

Activate only on the isolated DEV installation after an explicit disclosure, budget, credential and deployment approval. The DEV AI service and Gateway must both run with `DEPLOY_ENV=dev`, `NODE_ENV=development`, and `AI_DEV_LIVE_PILOT_ENABLED=true`. Do not alter the normal deploy defaults, production configuration, or Phase 9C. The Gateway signs pilot requests with the pilot-specific v2 proof only. The AI service rejects mode mismatch before consuming the nonce.

- Use a dedicated DEV AI PostgreSQL database with the full AI migration chain. Apply migrations in a separately authorized deployment step before enabling the pilot. Verify that the target is the isolated AI database. The pilot migration adds `ASSISTANT` and `ai.AiDevPilotAttempt`.
- Provision isolated Redis with existing admission settings, fixed maxmemory and noeviction. Configure Gateway `AI_RESOURCE_SAFEGUARDS_ENABLED=true`, `AI_ADMISSION_REDIS_URL` and `AI_ADMISSION_KEY_HMAC_SECRET`.
- Enable existing Gateway request signing and AI authentication, conversation HTTP, resource safeguards, persistence, message encryption, message operations, request verification, and retention cleanup and scheduling. Use distinct signing, JWT, fingerprint and encryption key material configured under the existing settings. Keep `AI_ENABLED=false`, `AI_MOCK_ENABLED=false` and `AI_INTERNAL_DEMO_ENABLED=false`.
- Supply the restricted project credential only through the DEV AI service's approved private launch configuration as `AI_DEV_OPENAI_API_KEY`. Set `AI_DEV_OPENAI_PROJECT=proj_7rmM2YsAWT2cG22kfp0e5p42`. Verify Standard-tier pricing, no unexpected surcharge, active billing and retention controls. Restrict external egress to the approved OpenAI origin and give Operations a way to block it independently. No key is required by the web or Gateway service.
- Set `AI_DEV_LIVE_PILOT_POLICY` to a JSON object containing `revision`, `validFromMs`, `expiresAtMs`, `budgetMicros`, `principals`, and `entries`. Use a positive monotonically increasing revision, a window at most eight hours, and at most 10 exact `{tenantId,userId}` pairs. Use at most four `{entryId,envelopeSha256}` entries. The budget must be positive and at most 10,000 microdollars across the dedicated pilot database. The documented Stage A/Stage B approval must cover the actual configured amount independently of any diagnostic budget.
- Each entry needs genuine Phase 3 disclosure evidence for the exact question and reference facts plus review of the composed-mode serialized envelope digest. Only the current Phase 3 catalog can supply facts. Review and extend the external catalog separately for any new topic. The shipped manifest approves zero live questions. In-app guidance releases do not grant external disclosure.
- Initially review only one question. `How do I get started with WorkPhelo?` is a candidate. Additional candidate topics are employee access, password resets, and leave requests. Activate those only after their exact externally transmitted facts are approved. The model may compose a short answer from the reviewed reference facts. Treat generated text as untrusted guidance and display it as plain text.

A held turn reserves 2,176 microdollars at rounded-up Standard token rates for the fixed 2,048-token accounting bound and 128 output tokens. The input bound validates reported usage after submission. Review the fixed envelope and provider pricing separately before approving the budget. Missing tokens and actual costs remain unknown. A billable hold persists through deployment, timeout, or conversation deletion. Only independently reconciled usage and spend may inform subsequent budgeting. The app does not retry, release or reset holds, or infer a zero charge from a missing reply.

### Browser acceptance and shutdown

On the DEV web build, sign in as an allowlisted internal user. Confirm `GET /api/v1/ai/eligibility` lists the reviewed questions and reports inference available for that account. Start a conversation and submit the approved question. Confirm the detail endpoint has an encrypted-at-rest `ASSISTANT` message and the panel shows the same text. Check that the recorded provider identifiers and reported usage match the attempt. Reuse the same idempotency key and verify no additional debit. For a non-allowlisted user, verify no pilot eligibility and no conversation access.

To stop, block provider egress or revoke its dedicated credential, then disable the pilot on Gateway and AI and restore the ordinary eligibility-only configuration. Preserve the DB, encrypted records, retention access and attempt ledger. The additive migration can stay applied. Do not delete ledger rows or restore the database while the same credential and pilot policy are armed. A claim cannot guarantee safety after administrative deletion or a stale restore. Disabling flags cannot retract bytes already written to the network. Budget and provider telemetry must be reconciled after shutdown.
