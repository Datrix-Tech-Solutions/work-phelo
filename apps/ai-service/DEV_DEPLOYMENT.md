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

### DEV activation configuration

Activate this optional isolated installation with the code-reviewed DEV allowlist, bounded budget and dedicated project credential. The DEV AI service and Gateway must both run with `DEPLOY_ENV=dev`, `NODE_ENV=development`, and `AI_DEV_LIVE_PILOT_ENABLED=true`. Do not alter the normal deploy defaults, production configuration, or Phase 9C. The Gateway signs pilot requests with the pilot-specific v2 proof only. The AI service rejects mode mismatch before consuming the nonce.

- Use a dedicated DEV AI PostgreSQL database with the full AI migration chain. Apply migrations in a separately authorized deployment step before enabling the pilot. Verify that the target is the isolated AI database. The pilot migration adds `ASSISTANT` and `ai.AiDevPilotAttempt`.
- Provision isolated Redis with existing admission settings, fixed maxmemory and noeviction. Configure Gateway `AI_RESOURCE_SAFEGUARDS_ENABLED=true`, `AI_ADMISSION_REDIS_URL` and `AI_ADMISSION_KEY_HMAC_SECRET`.
- Enable existing Gateway request signing and AI authentication, conversation HTTP, resource safeguards, persistence, message encryption, message operations, request verification, and retention cleanup and scheduling. Use distinct signing, JWT, fingerprint and encryption key material configured under the existing settings. Keep `AI_ENABLED=false`, `AI_MOCK_ENABLED=false` and `AI_INTERNAL_DEMO_ENABLED=false`.
- Supply the restricted project credential only through the DEV AI service's approved private launch configuration as `AI_DEV_OPENAI_API_KEY`. Set `AI_DEV_OPENAI_PROJECT=proj_7rmM2YsAWT2cG22kfp0e5p42`. Verify Standard-tier pricing, no unexpected surcharge, active billing and retention controls. Restrict external egress to the approved OpenAI origin and give Operations a way to block it independently. No key is required by the web or Gateway service.
- Set `AI_DEV_LIVE_PILOT_POLICY` to a JSON object containing `mode: "persistent"`, `revision`, `budgetMicros`, `principals`, and `entries`. Use a positive monotonically increasing revision, and at most 10 exact `{tenantId,userId}` pairs. A persistent policy can pin the three starters and eight reviewed follow-ups, with a hard maximum of eleven `{entryId,envelopeSha256}` entries. A time-bounded policy remains limited to four. The budget must be positive and at most 100,000 microdollars for the persistent policy across the shared DEV AI ledger. The documented Stage A/Stage B approval must cover the actual configured amount independently of any diagnostic budget.
- Normal engineering PR review controls DEV disclosure. The compiled allowlist requires exact published source text, release version, content digest and Responses envelope below. The environment policy can narrow that list by principal, entry ID, envelope digest and cumulative budget. In-app publication alone does not grant external disclosure. Changing or withdrawing a published entry makes its existing DEV pin fail closed. The external Product approval manifest and the operator and diagnostic paths retain their existing gates.
- The existing `getting-started` question keeps its `workphelo-product-guidance-v1` reference facts and exact 813-byte envelope, SHA-256 `e859923981276cf5036d572fed298f2d706faa9713bb88d41d9213ed65067aec`. The two new pins use exact published answers from release `workphelo-in-app-guidance-v3`, canonical catalog `workphelo-in-app-guidance-catalog-v2`.

| Entry | Question | Content SHA-256 | Envelope UTF-8 bytes | Envelope SHA-256 |
| --- | --- | --- | ---: | --- |
| `employee-records-and-access` | How are employee records different from user access? | `0c6b7cec2c5bea6ff2b8fe0bb5f547613bda318a47e03061ee06da6cd5c39b8d` | 1049 | `d1a8261231889b99eed2257ae3c25ff359695bf897e533dd52c6488f0f02295b` |
| `reset-workspace-password` | How do I reset my WorkPhelo password? | `c578fcf2797caccc8bd7d4761443f3d1ddce8fee4da1640f0114b7909f5542c1` | 1056 | `ce918fad4b2e819e82025aab1b81845e1924bdfe82e696e68ce4aca2698aae45` |

The password guidance follows the workspace-scoped Auth reset flow and uses the UI labels “Forgot your Password?”, “Send Reset Link” and “Update Password”. A successful reset request does not confirm account existence or delivery. Employee guidance follows the HR creation flow. Sign-in provisioning requires explicit system access, invite permission and a valid login email. The request contains only the canonical question and generic reference facts. It does not contain an actual email, password, reset token, employee record or previous chat turn. The model may compose a short answer from the reviewed facts. Render generated text as plain text. [Published facts](src/guidance/guidance-catalog.ts) · [Password reset implementation](../auth-service/src/auth/auth.service.ts) · [Employee access implementation](../hr-service/src/employees/employees.service.ts)


A held turn reserves 2,176 microdollars at rounded-up Standard token rates for the fixed 2,048-token accounting bound and 128 output tokens. The input bound validates reported usage after submission. Review the fixed envelope and provider pricing separately before approving the budget. Missing tokens and actual costs remain unknown. A billable hold persists through deployment, timeout, or conversation deletion. Only independently reconciled usage and spend may inform subsequent budgeting. The app does not retry, release or reset holds, or infer a zero charge from a missing reply.

### Contextual guidance

[The compiled follow-up catalog](src/inference/dev-contextual-guidance.ts) records the version, exact question and facts, module, implementation sources, applicability, review status, and independent content and envelope digests. Each follow-up and its topic starter must have their exact digests in the DEV policy. A starter explicitly changes the topic after its reply commits. A new conversation has no topic. Any other turn must match an exact follow-up in the topic of the latest adjacent stored USER and ASSISTANT pair. A missing pair, draft, or uncertain provider attempt cannot select a topic.

The service checks context on the owned conversation during admission, reservation, and final submission authorization. Only the last stored USER question is decrypted for that check, using the existing message encryption context. No schema or retention changes are needed. Admission rejects unsupported or out-of-topic requests before a provider claim. An idempotent replay reads the committed result even if the conversation has since changed topic.

The outbound request contains the selected canonical question, its fixed reference facts, and the existing model and output constraints. It contains no prior messages, no employee or tenant records, and no tools. The context and topic labels are application state. General guidance does not confer permission to view or modify business data.

For read-only browser acceptance, verify the starter suggestions on a fresh chat and reopen a saved conversation to check its topic-specific follow-ups. To roll back follow-ups while retaining the starters, use a higher persistent revision containing only the three original pins through the existing guarded rollout. Preserve all prior holds and the approved cap. Use the independent egress stop if external requests must be blocked immediately.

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
5. For the separate activation review, obtain the exact DEV `{tenantId,userId}` from fresh authenticated Auth current-state evidence, and the code-reviewed allowlist entry with the pinned composed-mode digest. Confirm the approved project data controls, credential provenance, billing and DEV spend cap. Bind the exact principal and approved `{entryId,envelopeSha256}` in a reviewed policy. No policy or credential is provided by this profile.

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

## Local Docker and ordinary DEV live inference

Use the existing frontend, Gateway, Auth and AI service for this rollout. The standalone deployment above is an independent option and is outside this rollout. Both application processes run with `NODE_ENV=production`. Only `DEPLOY_ENV=dev` with `AI_DEV_LIVE_PILOT_ENABLED=true` admits signed v2 conversation execution. The ordinary workflow defaults to eligibility-only. Existing production and Phase 9C deployment and execution settings do not change.

### Disposable browser fixture

Make a fresh worktree and use the ignored, mode-`0600` `.compose.local.env` file. Set local-only values for `LOCAL_AUTH_JWT_SECRET`, `LOCAL_AUTH_SEED_PASSWORD`, `LOCAL_AI_REDIS_ACL_FILE`, and the proof, encryption, fingerprinting and admission settings below. Use a private ACL directory and a file readable by the Redis container UID. Use only disposable Auth tenants and never point these commands at hosted DEV or production. Leave the real OpenAI credential unset.

```sh
local_ai() {
  docker compose --env-file .compose.local.env -f infrastructure/docker-compose.local-ai.yml "$@"
}
local_ai config --quiet
local_ai up -d postgres ai-admission-redis rabbitmq
local_ai run --rm local-migrate
local_ai run --rm --no-deps -e NODE_ENV=development auth-service node dist/prisma/seed.js
local_ai up -d auth-service api-gateway nextjs
```

The local migrator applies the existing Auth and AI migration chains using the same isolated PostgreSQL service with separate schemas. Sign in at `http://localhost:3000/acme-ghana/login` as a disposable seeded tenant user. Use the signed-in response from `GET /api/v1/auth/me` to populate `LOCAL_AI_FIXTURE_TENANT_ID` and `LOCAL_AI_FIXTURE_USER_ID`. Initialize Redis admission using the epoch formula above and the local admission key. Then run the offline override.

```sh
AI_DEV_LIVE_PILOT_ENABLED=true docker compose --env-file .compose.local.env \
  -f infrastructure/docker-compose.local-ai.yml -f infrastructure/docker-compose.local-ai.fixture.yml \
  up -d --build ai-service api-gateway nextjs
```

The AI builder runs a read-only mounted fixture bootstrap on an internal network. The bootstrap supplies one test-only disclosure and substitutes the injected transport with an in-process Responses fixture. Neither piece is packaged in the normal runtime image. Open the panel, start a conversation, submit “How do I get started with WorkPhelo?”, and verify the reply starts with “Offline fixture”. Reload, reopen the conversation, and replay the original append with the same body and idempotency key. Check one transport fixture invocation, one committed hold, and two encrypted message rows. Verify that another user in the same tenant and a user in another tenant cannot see the conversation. Tear down the local project when finished. Preserve its data until verification is complete.

### Separate first real local request

Keep the local database separate from any fixture ledger. Use the ordinary AI runtime image and the base Compose file with no fixture override or mounted script. Keep provider egress closed until authorized. Verify the allowed endpoint is `https://api.openai.com/v1/responses` and enable only approved egress for the AI container during the test. With an already reviewed egress-controlled Docker network, attach only AI using `docker network connect "$REVIEWED_LOCAL_EGRESS_NETWORK" "$(local_ai ps -q ai-service)"` after separate approval. The base Compose backend network is internal, so providing a credential alone still cannot reach OpenAI. Use the dedicated real-test ledger, preserve existing holds, and leave the rest of the local stack on its existing networks.

Build the reviewed release containing the DEV allowlist and verify the exact composed envelope digest. Use one verified principal and one entry. The policy remains available until disabled or replaced, while signed deadlines and authenticated session expiry continue to apply. Finance approval must cover the existing 2,176-microdollar application hold per turn, the applicable service tier, and reconciliation ownership. Use project `proj_7rmM2YsAWT2cG22kfp0e5p42` and inject a restricted project key securely as `AI_DEV_OPENAI_API_KEY` in AI only. After explicit execution authorization, submit the approved question once through the normal browser panel. Save sanitized response identifiers, ledger evidence and usage, then block egress and reconcile billing. Do not retry an ambiguous or claimed attempt.

### Existing DEV pipeline activation

Use the GitHub Actions `dev` environment. Set `AI_DEV_LIVE_PILOT_ENABLED` only after the activation prerequisites pass. The deploy-step inputs are:

| Purpose                | Environment input names                                                                                                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opt-in and Redis image | Variables `AI_DEV_LIVE_PILOT_ENABLED`, `DEV_AI_ADMISSION_REDIS_IMAGE`, `DEV_AI_ADMISSION_REDIS_ACL_FILE`                                                                                                                                                                |
| AI only                | Secrets `DEV_AI_DATABASE_URL` (maps to `DATABASE_URL`), `AI_DEV_OPENAI_API_KEY`, `AI_DEV_LIVE_PILOT_POLICY`, `AI_REQUEST_VERIFICATION_KEYS`, `AI_MESSAGE_ENCRYPTION_KEYS`, `AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID`, `AI_FINGERPRINT_KEYS`, `AI_FINGERPRINT_ACTIVE_KEY_ID` |
| Gateway only           | Secrets `AI_REQUEST_SIGNING_KEY`, `AI_REQUEST_SIGNING_KEY_ID`, `AI_ADMISSION_REDIS_URL`, `AI_ADMISSION_KEY_HMAC_SECRET`                                                                                                                                                 |
| Existing identity      | DEV `JWT_SECRET` continues to bind Auth, Gateway, and AI                                                                                                                                                                                                                |

1. Use the same approved DEV PostgreSQL database as Auth with the isolated `ai` schema. Apply the five existing AI migrations through `20261208140000_ai_dev_live_pilot` using a separate, temporary migration identity and `?schema=ai`. The deployment binds the runtime URL to the shared DEV database target and verifies the `pilot_app` identity, isolation and ledger grants in a read-only transaction. It does not run AI migrations.
2. Pin the Redis 7 admission image by digest and stage the reviewed ACL file on the host. In the existing `workphelo-dev` Compose project, start only `ai-admission-redis` with `--profile ai-live` and the reviewed inputs, with inference and provider egress off. Verify a private listener, 64 MiB, `noeviction`, and AOF. Disable the default user. The named `ai-admission` user needs connection, `INFO`, `EVAL` and the admission script commands `GET`, `EXISTS`, `TIME`, `TYPE`, `PTTL`, `HMGET`, `SET`, `HSET`, `PEXPIRE`, and `DEL`, key access scoped to admission buckets, and read-only access to `ai:admission:v1:epoch`. Use a separate administrator to set the current epoch and inspect state before recovery. Use `redis://ai-admission:<encoded-password>@ai-admission-redis:6379/0` for the Gateway.
   Redis checks all declared `EVAL` keys as read/write before running the script. Give `EVAL` its own command selector and keep the epoch read-only for the actual script commands. Use this ACL shape with a privately supplied password or password hash. Use the same shape locally.

   ```text
   user default off
   user ai-admission on <password-rule> %R~ai:admission:v1:epoch ~ai:admission:v1:{* +info +client|setinfo +get +exists +time +type +pttl +hmget +set +hset +pexpire +del (~ai:admission:v1:epoch ~ai:admission:v1:{* +eval)
   ```

   As the Redis administrator, verify that `ACL DRYRUN` allows `EVAL` with the epoch and a scoped key and denies direct epoch `SET` or `DEL`. Through the admission identity, a read-only `EVAL` that checks `redis.acl_check_cmd('SET', KEYS[1], 'probe')` for the epoch must return false. Test one admitted operation before allowing provider egress.

3. Record the exact principal from fresh authenticated Auth evidence, the code-reviewed envelope digest, the bounded DEV budget, and the project and credential configuration. Set the cap to the total of existing holds plus 2,176 microdollars when authorizing just one additional request. Use distinct DEV proof, encryption, fingerprint and admission keys. Operate and rehearse an independent provider egress stop and credential revocation. Verify provider routing and the active project’s data-handling and billing settings.
4. Set the DEV-only flag explicitly and use the ordinary DEV rollout. The script validates both service configs, verification key ID, the policy’s approved envelope and expiry, Redis epoch, and the database target before replacing the application services. It writes credentials only to their service-specific private configuration. The existing proxy and frontend URLs remain the same.
5. Verify authenticated eligibility for the one approved account, one genuine browser response, encrypted persistence and reload, duplicate replay, and denial for a non-allowlisted user. Internal readiness stays a foundation check. Use the authenticated endpoint to verify pilot eligibility.

For rollback, block provider egress or revoke the key and stop AI to terminate active connections. Disable the DEV flag, remove the provider credential from the deployment inputs, and recreate the existing services with the eligibility-only configuration. Verify `inferenceAvailable: false`, conversation creation `503`, and ordinary ERP health. Keep persisted Redis and PostgreSQL state, the encryption keys under restricted custody, retention access, and all unresolved holds. Never reset the ledger to rearm the same attempt.

### DEV AI bootstrap inventory

The separate **DEV AI bootstrap inventory** workflow uses the existing DEV
deployment SSH identity and pins the DEV host key. Set the DEV environment
variables `DEV_AI_BOOTSTRAP_SSH_HOST_KEY` and
`DEV_AI_BOOTSTRAP_SSH_FINGERPRINT` to the trusted DEV ED25519 public host key
(`ssh-ed25519 <base64>`) and its SHA-256 fingerprint. Keep `AI_DEV_LIVE_PILOT_ENABLED=false` during
inventory and provisioning. The workflow runs when its definition or script
changes on `dev`. For another inventory of the same revision, rerun its
completed job. The workflow also supports manual dispatch when GitHub has
registered that trigger on the default branch.

The workflow reports service presence, AI configuration presence and a
read-only ledger summary when the existing runtime identifies the dedicated AI
database and role. It probes certificate-validated TLS from AI without an HTTP
request or credential. An unconfigured database cannot be inventoried through
AI. TLS reachability alone does not verify host egress restrictions or project
entitlement. The inventory itself does not provision services or migrate data.

To bootstrap an absent Redis after inventory, set `DEV_AI_BOOTSTRAP_REDIS=true`
in the GitHub DEV environment and rerun the bootstrap inventory job. Keep the
explicit `AI_DEV_LIVE_PILOT_ENABLED=false`. The optional operation runs only on
a rerun or manual dispatch and shares the DEV deployment concurrency group.
Set the pinned official Redis 7 image in `DEV_AI_ADMISSION_REDIS_IMAGE` and set
`DEV_AI_ADMISSION_REDIS_ACL_FILE` to
`/var/www/apps/dev.workphelo.datrixtechsolutions.com/work-phelo/.dev-ai-bootstrap/admission.acl`.
Supply independently generated 64-character lowercase hex passwords as the
password component of `AI_ADMISSION_REDIS_URL` and as
`DEV_AI_BOOTSTRAP_REDIS_ADMIN_PASSWORD`. Use the existing admission HMAC secret.
The bootstrap creates only the private Redis service, refuses unmatched
existing ACL or volume state, and verifies the limits, admission ACL and epoch.
It never starts the AI or Gateway service or accepts the OpenAI credential.
Clear the bootstrap opt-in after the successful run. Continue database setup
using the existing DEV activation instructions.

### Shared PostgreSQL schema assessment

The bootstrap inventory uses the running DEV Auth connection to query only
PostgreSQL catalog metadata in a read-only transaction. It reports whether the
shared database has an `ai` schema, migration history, attempt ledger and
separate AI roles. It reports whether the existing deployment identity can
create roles and grant database CREATE and CONNECT, without logging the
database URL or role name. Where the runtime login exists, it reports effective cross-schema
table access, schema creation, role membership and elevated privileges. A
missing hosted schema does not imply that any other ledger may be reset.

AI's Prisma datasource and all five migrations are scoped to `ai`. Normal DEV
deployment compares the AI runtime URL and connected PostgreSQL database
against the host, port and database name of the existing shared DEV connection.
The existing ERP connection credential stays outside the AI container. Keep
inference off until the hosted catalog inventory and documented permission
checks pass. Use a separate
migration role, prevent AI access to ERP schemas, and deny the runtime role
DDL, access to migration history, ledger deletion and updates to reservation
amounts. The first migration executes `CREATE SCHEMA IF NOT EXISTS ai` and
requires the database-level CREATE privilege even when the schema exists.
Restrict that privilege to a controlled migration session and revoke it after
applying the chain. Never grant it to the runtime role. Retain existing holds, encryption keys, and migration history. This
assessment does not authorize or run a hosted migration.

For a confirmed fresh `ai` schema, use a DBA connection that has been checked
against the actual shared DEV target. Create the dedicated roles with no
membership grants. Substitute the verified database identifier for
`"<verified-dev-database>"`. Stop on any preexisting role or schema to
reconcile it before applying this template.

```sql
CREATE ROLE ai_dev_migrator NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE pilot_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA ai AUTHORIZATION ai_dev_migrator;
REVOKE ALL ON SCHEMA ai FROM PUBLIC;
GRANT CONNECT ON DATABASE "<verified-dev-database>" TO ai_dev_migrator, pilot_app;
GRANT CREATE ON DATABASE "<verified-dev-database>" TO ai_dev_migrator;
```

Set separate credentials through the approved secrets process. Enable LOGIN for
`pilot_app` when its restricted connection is provisioned, and for the migration
identity only for the migration session. With its verified
`DATABASE_URL` scoped to `?schema=ai`, run the pinned Prisma 5.22
`migrate deploy --schema apps/ai-service/prisma/schema.prisma`, then
`migrate status` with the same schema and confirm all five migrations applied.
Revoke database-level CREATE from the migrator and take the login out of service
after the run. Keep existing ledger rows, ownership and history intact.

Grant the runtime access to the conversation, message, receipt, nonce, quota
and execution-slot tables used by the live and retention paths. Grant the
ledger permissions separately. This is a template to review against existing
ownership and permissions before running any hosted SQL.

```sql
GRANT USAGE ON SCHEMA ai TO pilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  ai."AiConversation", ai."AiConversationMessage", ai."AiSubmissionReceipt",
  ai."AiRequestNonce", ai."AiTenantUsage", ai."AiOwnerUsage",
  ai."AiConversationUsage", ai."AiExecutionSlot" TO pilot_app;
GRANT SELECT, INSERT ON TABLE ai."AiDevPilotAttempt" TO pilot_app;
GRANT UPDATE ("completedAt", "inputTokens", "outputTokens", "providerRequestId", "providerResponseId")
  ON TABLE ai."AiDevPilotAttempt" TO pilot_app;
```

Do not grant access to `ai._prisma_migrations` or other business schemas. If
`ai` already exists, reconcile existing ownership, grants, ledger and keyrings
before applying changes. Keep hosted inference off during this preparation.

### Recover DEV after a slow Auth startup

Auth listens only after its startup permission backfill succeeds. Its DEV
health check grants up to 20 minutes of startup grace while still requiring a
successful `/health` before Gateway starts. If the failed revision already applied
its ERP migrations, set the DEV environment variable
`DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS=true` for a reviewed recovery rollout. It skips
the deploy script's migration and seed commands after checking migration status
and retains all health checks. Auth's existing startup backfill still runs when
ordinary deployment recreates Auth. Keep recovery enabled until any planned ERP
migration and seed run has been reviewed. Service health alone does not establish
that running the seeds is safe.

Hosted live AI requires this same recovery flag. The rollout still checks the
eight ERP migration histories and stops if one is not current. It leaves the
existing ERP containers, their environment files, and their image selections in
place. It starts only AI, applies the existing provider egress guard, checks AI
health and then starts Gateway with no dependency recreation. Redis admission,
shared-schema permission checks, policy binding and normal service health
checks remain mandatory. A deploy-script change records a passive run of the
existing egress workflow so the exact merged revision can be rehearsed before
arming. That run does not open egress.

### Invoke the shared DEV AI database bootstrap

A DBA must first verify the database behind the existing `DEV_DATABASE_URL`, then
create `ai_dev_migrator` and `pilot_app` using the shared-schema procedure above.
The DBA can leave `ai` absent for the first run. The normal ERP credential is
used only to derive the existing target digest. It is never sent to the
migrator, the AI role verifier, or the bootstrapped AI service.

In **Settings → Environments → dev → Environment secrets**, set
`DEV_AI_MIGRATION_DATABASE_URL` to the temporary `ai_dev_migrator` connection and
`DEV_AI_DATABASE_URL` to the separate `pilot_app` connection. Use the same
verified host, port and database, `?schema=ai` and the DEV database TLS
requirements for both. Keep `AI_DEV_LIVE_PILOT_ENABLED=false`. Confirm Auth,
Gateway and AI are healthy on a release that includes the shared preflight.

Set the DEV environment variable `DEV_AI_DB_BOOTSTRAP_ENABLED=true` immediately
before running **Actions → Bootstrap shared DEV AI database** on `dev`. Use
**Run workflow** if available. Where the workflow is registered only on `dev`,
rerun all jobs on the latest completed passive run for the reviewed revision.
The initial push run is always inactive. The bootstrap serializes with the
ordinary DEV rollout, verifies the database and both identities, uses the
deployed pinned Prisma CLI, checks migration history, grants only AI access and
verifies the runtime role and ledger. It keeps the migration and runtime
credentials in separate temporary files and does not accept an OpenAI key.

After migration, run the same explicit workflow with
`DEV_AI_DB_BOOTSTRAP_MODE=retire` and live inference off. This mode verifies the
complete migration history and reads the ledger before the existing DEV
administrative identity revokes the migrator's database CREATE privilege and
clears its temporary password and login. Clear the bootstrap opt-in, return the
mode to `migrate`, and remove the retired migration secret. For a future reviewed
migration, have the DBA issue a new temporary password and grant the minimum
required privileges, then repeat verification and retirement. Keep the runtime
credential and ledger. A failed migration needs DBA review of
the existing migration history. The workflow never resets or repairs it
automatically.

### Verify DEV activation inputs without enabling inference

Set `DEV_AI_DB_BOOTSTRAP_MODE=inspect` with the database bootstrap opt-in and
live inference both set to `false`. Run the same shared DEV AI bootstrap workflow
for the reviewed DEV revision. It uses only the existing restricted runtime
connection, verifies effective grants, and reads aggregate ledger state in a
read-only transaction. It does not apply migrations, change roles, or use the
retired migration credential. Restore the mode to `migrate` after inspection.

Store the verified project credential in the DEV environment secret
`AI_DEV_OPENAI_API_KEY`. The inspection checks presence and plausible OpenAI key
syntax in a separate runner step. It prints only the result, and the credential
does not go to the host inventory. No fingerprint reference or provider
request is required. Format validation does not establish project ownership,
entitlement, or billing. Use the existing dashboard verification for those.

### Initialize fresh shared DEV AI roles using the deployment identity

Use **Initialize shared DEV AI roles** only when the read-only hosted inventory
confirms that the existing deployment reference can create roles and grant
CONNECT and CREATE on the verified database, and that the `ai` schema and both
AI roles are absent. This operation uses the deployment identity only for the
two role definitions and scoped database grants. It does not run migrations.

Generate a temporary RSA 3072-bit key pair in an authorized private directory.
Set `DEV_AI_ROLE_EXPORT_PUBLIC_KEY` in the DEV environment to the base64-DER SPKI
public key and retain the private key locally. Set
`DEV_AI_INITIALIZE_ROLES=true` with `AI_DEV_LIVE_PILOT_ENABLED=false`. Run the
role workflow on `dev`, or rerun all jobs of its passive run after review.
After the exact run succeeds, download only its
`encrypted-dev-ai-role-credentials` artifact and run:

```sh
node .github/scripts/dev-ai-role-credential-export.cjs stage \
  <encrypted-export.json> <private-key.pem> <successful-run-id> <reviewed-head-sha>
```

The tool checks the run and revision, opens the credential export locally, sends
the separate connection URLs to GitHub over stdin, and refuses to overwrite
existing DEV AI secret names. It retains the database endpoint and existing TLS
mode, certificate and validation settings. It refuses an ERP client certificate
identity, which requires a separately provisioned identity. Clear the role
initialization opt-in and public key variable, then follow the separate migration
workflow with live inference still off.

### Hosted DEV AI outbound controls

The ordinary DEV release remains eligibility-only. Hosted live deployment
requires an explicit egress arm and starts the AI listener only after the host
installs a default-deny output policy in that container's network namespace.
The firewall accepts IPv4 TCP 443 to the resolved OpenAI address set, TCP 5432
to the verified database pooler addresses, loopback, and replies to incoming
connections. The existing HTTPS transport separately fixes the provider
hostname, certificate verification, method and path. The firewall is an IP
control and addresses on a shared CDN do not establish hostname identity.
Address rotation fails closed until the next guarded deployment.

Use **Actions → Control DEV AI egress** with the DEV environment variable
`DEV_AI_EGRESS_ACTION=rehearse` while inference is off. If dispatch is unavailable,
rerun the passive run at the reviewed DEV revision. The rehearsal uses a
credential-free disposable container on the same bridge, verifies a denied
unrelated connection and a certificate-valid provider TLS socket, and stops
the disposable container with that socket open. It sends no HTTP request.

After provider project checks pass, use the same workflow with
`DEV_AI_EGRESS_ACTION=arm` while inference is off. The arm expires after 45
minutes. To stop, use `DEV_AI_EGRESS_ACTION=stop` and run the pre-existing reviewed
workflow revision. It runs independently of normal deployment, invalidates the
host startup and submission gate, and immediately stops the live AI container
to close its sockets. Restore eligibility-only mode through the ordinary DEV
deployment. Keep the attempt ledger and holds intact and clear the action
variable after a one-off run. This control never changes the shared host or ERP
container firewall.

### Persistent hosted DEV policy revisions

Start the hosted persistent policy at revision 2 or greater. Revision 1 was the
time-bound pilot. The host pins the revision and a hash of the exact policy
bytes next to its egress state. An identical revision and policy can be
redeployed. Any policy change requires a strictly greater revision. The AI
startup and provider transport check this state through the read-only mount.
Protect the host's egress state across backup and restore. If it is lost, recover
the trusted highest deployed revision before rearming. The ledger also rejects
revisions below the highest recorded attempt.

The egress arm has a bounded launch window and does not expire the running
feature. A policy replacement leaves the cumulative ledger intact. A fully
reserved cap leaves chat history available without admitting another paid turn.

The hosted live append window is 24 seconds from Gateway receipt, with the
existing five-second Auth/admission window. AI reserves four seconds for
persistence and response delivery. The DEV coordinator stops after at most
19 seconds, and the DEV Responses transport stops after at most 15 seconds.
The signed deadline can shorten either bound. Other routes, provider callers,
and budgets retain their existing limits.

## Controlled multi-tenant DEV beta

The legacy single-account deployment works with its existing policy and database. Beta
activation is explicit. Set `tenantBeta: true` on a new persistent DEV policy revision
only after the dedicated AI bootstrap has applied migration
`20261211220000_ai_dev_tenant_beta` and verified all six AI migrations. Keep
`DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS=true`. Use the existing temporary restricted
migration identity against the verified shared DEV database and `schema=ai`, then
retire the migration login. No normal deploy runs this migration. Use the existing
guarded release sequence after staging the policy.

### Enrollment and allowance administration

The established hosted DEV database administration path controls enrollment. The
application runtime can only read enrollment revisions and insert reservation
attribution. It cannot change enrollments, change attribution, reduce holds, or
delete either ledger. No browser, tenant-admin role, or platform role overrides the
policy. This phase exposes no administrative HTTP surface.

For each explicitly approved DEV tenant, verify its ID and the intended user IDs
from current Auth state before changing anything. An enrollment does not enroll
users by itself. The existing policy `principals` list is the explicit baseline AI
entitlement and must list each exact tenant/user pair. Keep the reviewed entry pins
and the existing hard global cap. Never derive an enrollment or an entitlement from
a browser-supplied tenant selector. Do not enroll a real tenant as part of migration.
Once any enrollment revision exists, a legacy policy cannot restart the live
service. Disable inference or use a higher beta revision to roll back access.

An authorized database operator can append a scoped enrollment revision with psql
variables `tenant_id`, `status`, `budget_micros` and `change_ref`. Set the last variable
to the reviewed change reference. Use `enabled`, `disabled` or `suspended`. For a
suspension or disable, keep the current allowance. Execute against the verified DEV
AI schema only, with the authorized database owner and `ON_ERROR_STOP=1`.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('workphelo.ai.dev-live-budget.v1', 0));
INSERT INTO ai."AiDevTenantEnrollment" ("tenantId", "revision", "status", "budgetMicros", "changeRef")
SELECT :'tenant_id', COALESCE(MAX("revision"), 0) + 1, :'status',
       :'budget_micros'::integer, :'change_ref'
FROM ai."AiDevTenantEnrollment" WHERE "tenantId" = :'tenant_id';
COMMIT;
```

The database records the login and modification time. Record the authenticated
operator identity in the reviewed change reference when the database uses a shared
operator role. Roll back a control change with a new higher enrollment revision.
For incident response, use the independent egress stop. A policy change cannot
retract provider bytes after submission admission.

### Read-only usage

An authorized operator can inspect one reviewed tenant using the following
read-only query. No conversation content or provider credentials participate.

```sql
BEGIN READ ONLY;
WITH enrollment AS (
  SELECT "tenantId", "revision", "status", "budgetMicros"
  FROM ai."AiDevTenantEnrollment" WHERE "tenantId" = :'tenant_id'
  ORDER BY "revision" DESC LIMIT 1
), tenant_ledger AS (
  SELECT COALESCE(SUM(a."costMicros"), 0) AS held,
         COUNT(*) FILTER (WHERE a."completedAt" IS NOT NULL) AS completed,
         COUNT(*) FILTER (WHERE a."completedAt" IS NULL AND a."inFlightUntil" > now()) AS in_flight,
         COUNT(*) FILTER (WHERE a."completedAt" IS NULL AND a."inFlightUntil" <= now()) AS unknown
  FROM ai."AiDevTenantReservation" r JOIN ai."AiDevPilotAttempt" a USING ("operationId")
  WHERE r."tenantId" = :'tenant_id'
), global_ledger AS (
  SELECT COALESCE(SUM("costMicros"), 0) AS held FROM ai."AiDevPilotAttempt"
)
SELECT e."revision", e."status", e."budgetMicros", t.held, t.completed, t.in_flight, t.unknown,
       GREATEST(0, LEAST(e."budgetMicros" - t.held, :'global_cap_micros'::integer - g.held)) AS available
FROM enrollment e CROSS JOIN tenant_ledger t CROSS JOIN global_ledger g;
COMMIT;
```

The allowance is cumulative. All historic pilot attempts retain their original
rows and count against the global cap. They are not retrospectively assigned to a
tenant. A beta claim uses the same ledger plus one attribution row, both inserted
in the original atomic reservation transaction. Pre-claim refusals have no
reservation and are excluded from spending summaries. A non-completed claim that
outlives its in-flight window remains held as UNKNOWN. Keeping a hold does not
establish that the provider billed it. Reconciliation uses the existing receipt
and token fields without reducing holds.

For browser acceptance, sign in separately to two expressly enrolled test tenants
and check eligibility, the reviewed suggestions, and isolated saved history.
Verify an unenrolled tenant and an unapproved user do not receive suggestions.
Comparing statuses and opening history do not require submitting a prompt.

### Ordinary DEV ERP migrations and seed controls

The recovery flag was added to avoid ERP migration and seed writes during
DEV recovery. Recovery later gained an applied-migration status check, so
a candidate with a pending migration stopped before application rollout.
The ordinary DEV migration mode now has its own setting.

- `DEV_ERP_MIGRATION_MODE` defaults to `verify`. Use `auto-first` in the
  GitHub `dev` environment for the first approved AnalyticsReport rollout,
  then set it to `auto` after verifying the result.
  Leave `DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS=true`
  for the guarded AI live and maintenance workflow requirements. Those
  guarded runs always check status and skip ERP writes.
- The runner computes the target privately from `DEV_DATABASE_URL` and
  verifies it against the independently provisioned restricted
  `DEV_AI_DATABASE_URL` (`pilot_app`, schema `ai`). The helpers also check
  the pooler project and matching TLS settings. Only the fingerprint is
  passed to the ERP migration runner, which checks each service connection
  against it. No environment variable for a manually copied digest is needed.
- Leave `DEV_AUTH_SEED_ENABLED` and `DEV_HR_SEED_ENABLED` unset or set to
  `false`. They are separate, explicit seed opt-ins for ordinary DEV.
  Auth's seed can update an existing admin password or tenant status. HR's
  seed can relink existing employee records.

In automatic mode, preflight all eight ERP service images before any
migration. Check the connected database, expected service schema and
Prisma migration ledger in a read-only transaction. Subscription retains
its existing default ledger namespace and its billing model schema.
Reject failed attempts, missing or divergent ledgers, and modified applied
SQL. Apply pending migrations in service order using each image's packaged
Prisma 5.22 CLI. Recheck the ledger and Prisma status before service
rollout. Database credentials and raw CLI diagnostics stay out of the
migration output. A failed apply can leave earlier service migrations
committed. Inspect the ledger before resuming from a failure.

For the first rollout, confirm the reviewed staged Auth image and archive
digest with the read-only inventory. The ordinary pipeline in `auto-first`
requires 35 clean Auth migration records and
`20261212100000_add_analytics_reports` as the only pending migration across
all eight services. It verifies the exact SQL checksum and absence of the
table and named indexes, rechecks Auth before applying, and confirms 36
completed Auth records and all four catalog objects before service rollout.
Both seeds must be off. Confirm all eight status checks, required service
health and AI continuity before switching to `auto`. If the first rollout
fails after any writes, re-inventory before choosing the next action. Use
status-only mode to suspend automatic migrations during recovery.
