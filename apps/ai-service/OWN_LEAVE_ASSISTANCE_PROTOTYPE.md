# Local own-leave balance prototype

This is a local-only WorkPhelo read capability. It does not use semantic
resolution, the AI service, the existing Product Guidance catalog, or the
self-service balance endpoint that can initialize missing leave data.

## Contract and isolation

The Chat card calls `GET /api/v1/hr/leave/assistance/own-annual-balance`
only when the local browser flag is enabled. The call is same-origin,
authenticated, no-store, and has no inputs, query parameters, redirects,
conversation writes or automatic refresh/retry. The card holds its result
in React component state and clears on dismiss, account change, navigation,
or page hide. Its label and formatting are fixed.

Gateway validates a normal signed-in JWT and reads Auth current state.
Only the configured prototype tenant and a current principal with HR enabled,
Leave enabled, and an explicit `leave-self:VIEW` grant pass. Gateway creates
the same signed HR Gateway assertion that already binds the access-token and
permission hashes and adds the fixed operation, method, HR path, a random
nonce and a ten-second expiry. HR checks the existing JWT and permission
guards, then independently verifies the fixed operation and explicit grant.
The legacy administrator shortcut does not grant this capability. Gateway
rechecks current Auth authorization before forwarding an approved balance
and rejects stale or revoked access. Authorization and delivery remain
separate events, so this does not claim atomic revocation at network write.

HR atomically claims the signed nonce using an exclusive file in a
pre-provisioned private local state directory. A second claim fails even
across processes sharing the directory. The claim and directory are synced.
This is a single-host prototype. Do not operate multiple nodes with
different replay directories or restore or remove replay files while any
issued proof may still be valid. An unavailable state directory, replay,
audit sink failure or database failure withholds data. The audit records
only a hashed reference, an HMAC-pseudonymized tenant/principal, time and
fixed outcome. It does not contain credentials, identifiers in clear,
prompts, or balance data. HR's ready event is not a claim that Gateway
delivered the response after its final Auth check.

The PostgreSQL transaction sets and verifies read-only mode before either
repository read. It resolves the linked active/probationary employee from
the authenticated user and tenant. The balance query independently scopes
employee, balance and leave-type tenants, ownership, active and applicable
leave type, the explicitly approved type ID and UTC balance year. Exactly
one row is required. A real zero remains zero. Accrual calculation uses
existing HR arithmetic and withholds invalid or missing data. The query
does not call balance initialization, defaults or seed methods.

The successful JSON is exactly:

```json
{
  "status": "available",
  "year": 2026,
  "availableDays": 7,
  "asOf": "2026-07-10T12:00:00.000Z"
}
```

Failures use a generic unavailable response. Gateway bounds and validates
upstream JSON and discards extra fields, partial payloads or noncanonical
timestamps. It never logs this route's content or forwards HR headers to the
browser. No leave records, counts or IDs enter any AI turn, model envelope,
analytics, client-side cache or operational error body.

## Local configuration and checks

Gateway and HR both require `DEPLOY_ENV=local`,
`NODE_ENV=development` or `test`, and `OWN_LEAVE_PROTOTYPE_ENABLED=true`.
Hosted DEV and production continue to be unavailable. For an isolated
run, set the same synthetic `OWN_LEAVE_PROTOTYPE_TENANT_ID` on Gateway
and HR. Configure the synthetic approved `OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID`
in HR. Set HR's `OWN_LEAVE_PROTOTYPE_STATE_DIR` to a private local directory
owned by the service user, mode 0700, under a trusted parent. Pre-create
its `audit.jsonl` as a regular file owned by the same user, mode 0600.
The state directory is not the database or a result cache. Keep it
intact during the run and rotate it only offline after all proofs expire.
The browser flag is `NEXT_PUBLIC_OWN_LEAVE_PROTOTYPE_ENABLED=true` in
a local non-production web build; the server remains authoritative.

Run the integration suite with synthetic Auth state, a local Gateway and
HR, and mocked repository reads. The optional PostgreSQL test requires
a blank disposable instance at loopback port 54418, using database
`workphelo_own_leave_fixture`, user `fixture`, and schema `hr`. Set
`OWN_LEAVE_DISPOSABLE_DATABASE_URL` to that disposable connection only.
The test verifies the database identity and requires an empty schema.
Its direct SQL creates only three minimal fixture tables and synthetic
records. It never runs an ERP migration or seed, and tests SQLSTATE 25006
when attempting a write through the read-only barrier. Remove the
disposable instance after testing. The frontend client tests run with
`node --test src/lib/ai/ownLeaveBalance.test.mjs` from the web workspace.

## Hosted release remains blocked

Before any hosted implementation, obtain explicit authorization for the
tenant type mapping and authorized employee population, agree the HR
balance-year boundary across time zones, and establish reviewed audit
retention and deployment-grade shared replay protection. Confirm the
HR read role and relation joins against a production-equivalent disposable
schema, revocation and network race behavior, front-end session cleanup
and absence of telemetry, and separate ability to disable the capability.
Do not replace normal HR, Gateway or Auth release gates. No deployment,
migration, configuration change, real employee read or provider operation
is part of the local prototype.
