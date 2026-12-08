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

## Standalone pilot deployment and routing review

[The pilot Compose file](../../infrastructure/docker-compose.dev-ai-pilot.yml) is a separate, opt-in project. The ordinary DEV workflow never uses it. All services are in the explicit `pilot` profile, with no automatic restart. Both application services use `DEPLOY_ENV=dev` and `NODE_ENV=development`. The shared DEV Gateway and AI service keep their existing production-mode settings.

The only published listener is the pilot Gateway at `127.0.0.1:4110`. PostgreSQL, Redis and AI join only the internal pilot network. The pilot Gateway also joins `workphelo-dev-network` for current-state checks against the existing DEV Auth service. Its required HR and notification URLs are loopback discard destinations. Other ERP upstreams are unconfigured. Operations must prevent access to the pilot listener from untrusted host users or network peers. The Compose file gives AI no external egress. A later, separately authorized host egress control must allow only the pinned provider destination and support an independent stop. The existing adapter opens a direct TLS connection, so setting an HTTP proxy environment variable does not establish that boundary.

### Private configuration to prepare

Review and pin all four image digests. Use an approved private mode-`0600` input file or a controlled equivalent. Keep the rollout shell and Docker access restricted. Use `docker compose config --quiet` with real inputs because full config rendering can expose injected values. Validate full rendered output with synthetic inputs only.

| Boundary            | Operator input names                                                                                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image selection     | `DEV_AI_PILOT_GATEWAY_IMAGE`, `DEV_AI_PILOT_AI_IMAGE`, `DEV_AI_PILOT_REDIS_IMAGE`, `DEV_AI_PILOT_POSTGRES_IMAGE`                                                                                                                  |
| Disabled by default | `DEV_AI_PILOT_ENABLED` defaults to false. Keep `DEV_AI_PILOT_POLICY` unset until the identity, envelope, spend and activation window are reviewed.                                                                                |
| Auth and proof      | `DEV_AI_PILOT_JWT_SECRET` is the existing DEV Auth JWT secret. `DEV_AI_PILOT_SIGNING_KEY`, `DEV_AI_PILOT_SIGNING_KEY_ID` and `DEV_AI_PILOT_VERIFICATION_KEYS` carry the matching pilot-only proof key and key ID.                 |
| AI encryption       | `DEV_AI_PILOT_ENCRYPTION_KEYS`, `DEV_AI_PILOT_ENCRYPTION_ACTIVE_KEY_ID`, `DEV_AI_PILOT_FINGERPRINT_KEYS`, `DEV_AI_PILOT_FINGERPRINT_ACTIVE_KEY_ID`                                                                                |
| Redis admission     | `DEV_AI_PILOT_REDIS_ACL_FILE`, `DEV_AI_PILOT_REDIS_PASSWORD_URLENCODED`, `DEV_AI_PILOT_ADMISSION_HMAC_SECRET`                                                                                                                     |
| Dedicated database  | `DEV_AI_PILOT_POSTGRES_BOOTSTRAP_PASSWORD_FILE` is mounted only into PostgreSQL. `DEV_AI_PILOT_APP_DB_PASSWORD_URLENCODED` supplies the restricted `pilot_app` password for the fixed internal database `workphelo_ai_dev_pilot`. |
| OpenAI              | `AI_DEV_OPENAI_API_KEY` is accepted only by the pilot AI service. The Compose profile pins `AI_DEV_OPENAI_PROJECT=proj_7rmM2YsAWT2cG22kfp0e5p42`. Leave the credential unset during an offline rehearsal.                         |

Use distinct random 32-byte signing, encryption, fingerprinting and admission key material. The signing key ID is the SHA-256 of its decoded key bytes. Supply the key rings in the format required by the existing validators. Keep the Redis ACL file in private storage with read access for the Redis container UID. Its default user must be disabled, its named `pilot-admission` user must use the matching restricted credential, and its epoch key must be read-only to that user. Grant only required admission and connection commands and the scoped admission keys. Use a distinct Redis administration identity to initialize the epoch after verifying Redis 7, fixed maxmemory and `noeviction`. The epoch value is the Redis `run_id`, a colon and the hex HMAC-SHA-256 of `workphelo.ai.admission.v1` using the decoded admission HMAC key. Inspect existing state before setting the epoch, including after a restart. A stale or missing epoch denies requests. Preserve buckets and incomplete markers.

### Database and pre-activation sequence

1. Confirm the target host, reviewed image digests, approved private input paths and existing DEV Auth network. Run the syntax check from the repository root. This command does not start services.

   ```sh
   docker compose --env-file "$PILOT_ENV_FILE" -f infrastructure/docker-compose.dev-ai-pilot.yml --profile pilot config --quiet
   ```

2. After a separate deployment approval, keep provider egress and host routing disabled. Start only `pilot-postgres` and `pilot-redis` with the standalone profile. Use the persistent project-specific volumes. Verify that the target is `workphelo_ai_dev_pilot` on the pilot network before database initialization. Do not reuse an ERP database.
3. Create a dedicated non-superuser schema-owner migration role and a separate restricted `pilot_app` role in `workphelo_ai_dev_pilot`. Deny public connections and schema creation. Apply the existing AI migration chain, including `20261208140000_ai_dev_live_pilot`, using a reviewed offline migrator image containing the pinned Prisma 5.22 CLI and the reviewed repository schema and migrations. The shipped AI runtime image omits the CLI and migration files. Attach the short-lived migrator only to `workphelo-dev-ai-pilot_pilot-private`. Inject its migration-only `DATABASE_URL` through an approved private env file and run `prisma migrate deploy --schema /reviewed/prisma/schema.prisma`, then `prisma migrate status` against that same target. Pass neither the bootstrap credential nor the OpenAI key to this migrator. Verify the new enum value, ledger table and applied migration before starting application services. Grant `pilot_app` usage of schema `ai` and required table privileges, with no DDL, ledger deletion or migration-history privileges.
4. Initialize Redis admission and verify the isolated services without public routing or provider access. With the pilot off, confirm eligibility still reports inference unavailable. Inspect the actual Docker network attachments and make sure AI has only the internal pilot network. Rehearse shutdown and confirm the ordinary Gateway stays healthy. Do not apply policy or signing settings to the shared services.
5. For the separate activation review, obtain the exact DEV `{tenantId,userId}` from fresh authenticated Auth current-state evidence, the expiring Phase 3 decision for the exact candidate question and facts, and independent review of the serialized composed-mode digest. Confirm the approved project data controls, credential provenance, billing and DEV spend cap. Bind the exact principal and approved `{entryId,envelopeSha256}` in a reviewed policy. The candidate `getting-started` entry remains pending. No policy or credential is provided by this profile.

### Host routing for separate Operations review

Only the following public DEV paths may use the pilot Gateway. Preserve the complete raw URI and query string. The existing Gateway remains responsible for canonical methods, targets, cookies or bearer credentials, browser origin, idempotency key, current Auth state, and the signed v2 pilot request proof. The proxy must never send a request straight to AI.

| Public path                                | Route behavior                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| `/api/v1/ai/eligibility`                   | Exact match, existing authenticated eligibility handler                   |
| `/api/v1/ai/conversations`                 | Exact match, existing create and list handlers                            |
| `/api/v1/ai/conversations/<uuid>`          | One lowercase canonical UUID segment, existing detail and delete handlers |
| `/api/v1/ai/conversations/<uuid>/messages` | Same UUID constraint, existing append handler                             |

For Nginx, review three selectors in the existing DEV API virtual host. Use the same reviewed forwarding stanza in each.

```nginx
location = /api/v1/ai/eligibility { include /reviewed/dev-ai-pilot-forward.conf; }
location = /api/v1/ai/conversations { include /reviewed/dev-ai-pilot-forward.conf; }
location ~ "^/api/v1/ai/conversations/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(/messages)?$" {
    include /reviewed/dev-ai-pilot-forward.conf;
}
```

The reviewed forwarding stanza uses `proxy_pass http://127.0.0.1:4110;` without a URI and `proxy_next_upstream off;`. Preserve `Cookie`, `Authorization`, `Origin`, `Content-Type`, and `Idempotency-Key`, do not log their values, and disable proxy caching. Strip browser-supplied identity or integrity proof headers at ingress. The Gateway also strips its internal context and proof headers and constructs authenticated assertions itself. Existing nonpilot selectors continue to route to the ordinary Gateway, including Product Guidance, Swagger, Auth and ERP routes. Verify regex precedence, rejected aliases and spoofed headers with the actual ingress configuration before enabling it. Do not configure automatic failover for a possibly submitted request.

### Acceptance and emergency rollback

After separate authorization, apply the approved ingress selectors and narrowly scoped provider egress and launch inputs. Verify the allowlisted account can create a conversation and sees only the approved question. Execute the single approved browser turn and verify the encrypted stored `ASSISTANT` reply and the ledger’s request or response IDs. Confirm replay uses the committed receipt and a non-allowlisted user receives no pilot eligibility or conversation access. Do not make a second attempt after an uncertain result.

For emergency stop, independently deny provider egress and stop the pilot AI service to close active sockets. Revoke the dedicated key if needed. Remove the pilot ingress selectors and reload the ordinary eligibility-only routing, then stop the pilot Gateway. Confirm eligibility unavailable and conversation requests returning 503 on the ordinary DEV path. Keep the PostgreSQL and Redis volumes, attempt ledger, and authorized retention access. Never run `down -v`, delete a claim, or rearm against a stale restore. A stop cannot retract bytes already transmitted. Reconcile known and uncertain costs before any later rearm.
