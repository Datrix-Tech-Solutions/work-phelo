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

HR uses its existing Redis client to atomically claim the hash of the signed
nonce before audit or any database read. Every HR replica must use the same
Redis server process and namespace. A single Lua operation checks the pinned
server run ID, bounded memory with `noeviction`, and the private namespace
epoch marker before claiming a nonce with `SET NX PX`. The 30-second TTL
covers the ten-second proof lifetime plus clock skew and margin. Gateway and
HR clocks must be synchronized. Redis errors, connection loss, missing or
changed markers, and a mismatched run ID withhold the result. The client
does not retry or reconnect automatically. There is no local replay fallback.

The file in the private state directory is an audit sink. A start or outcome
audit failure withholds the result and consumes the claimed proof. Audit
records contain a hashed reference, an HMAC-pseudonymized tenant/principal,
time and a fixed outcome. They contain no credentials, cleartext
identifiers, prompts or balance data. HR's ready event precedes Gateway's
final Auth check and does not establish delivery.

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
in HR. Set HR's `OWN_LEAVE_PROTOTYPE_STATE_DIR` to a local, service-owned
mode-0700 directory under a trusted parent. Pre-create its `audit.jsonl` as
a service-owned regular file with mode 0600. Replicas can use separate
audit directories.

For local integration only, use a disposable standalone Redis 7 server with a fixed
positive `maxmemory` and `noeviction`. Configure the same values on all
HR replicas:

- `OWN_LEAVE_PROTOTYPE_REPLAY_REDIS_URL` authenticates as
  `own-leave-replay` on Redis database 0.
- `OWN_LEAVE_PROTOTYPE_REPLAY_RUN_ID` pins the process `run_id` from
  `INFO server`.
- `OWN_LEAVE_PROTOTYPE_REPLAY_EPOCH` pins a random 32-byte lowercase hex
  value placed in `own-leave:replay:epoch` by the fixture administrator.

The client verifies its authenticated username using `ACL WHOAMI`. The
claim script also denies claims if that identity can overwrite or delete
the marker or flush the database. Use a dedicated ACL identity with
`+eval +info +get +set +acl|whoami`,
`%R~own-leave:replay:epoch`, `%RW~own-leave:replay:claim:*`, and all other
commands disabled. The HR identity cannot modify the marker or delete
claims. Use a trusted private path to Redis and synchronize clocks. If
Redis is replaced, restored, or loses its marker, stop serving the prototype
and allow all outstanding proofs to expire before setting a new marker
and re-pinning every replica. Do not re-create the old marker, route replicas
to independent primaries, or reuse the ERP queue account or AI admission
Redis. Missing configuration also denies the read.
The browser flag is `NEXT_PUBLIC_OWN_LEAVE_PROTOTYPE_ENABLED=true` in
a local non-production web build; the server remains authoritative.

Run the integration suite with synthetic Auth state, a local Gateway and
HR, and mocked repository reads. Set
`OWN_LEAVE_DISPOSABLE_REDIS_URL=redis://127.0.0.1:54419/0` to run the
real Redis suite against a blank loopback fixture with `maxmemory 32mb`
and `noeviction`. The suite uses its admin connection only to initialize
the synthetic ACL and marker and to simulate authority loss. It verifies
one concurrent winner across independent HR clients and audit directories.
Discard the Redis instance afterward.

The optional PostgreSQL test requires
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
retention and verify the Redis ACL, clock, restart and recovery controls on
the actual hosted topology. Confirm the
HR read role and relation joins against a production-equivalent disposable
schema, revocation and network race behavior, front-end session cleanup
and absence of telemetry, and separate ability to disable the capability.
Do not replace normal HR, Gateway or Auth release gates. No deployment,
migration, configuration change, real employee read or provider operation
is part of the local prototype.

## Read-only hosted readiness inventory

After the workflow change has been reviewed and merged, dispatch **DEV AI
bootstrap inventory** on the `dev` ref with **Report DEV own-leave and Auth
readiness (read-only)** selected. This selects an exclusive code path.
It reads Docker state, runs fixed health and Redis metadata probes, and
checks migration status on the **running** Auth image using its installed CLI.
It does not call the own-leave endpoint or sample HR rows, claim a nonce,
provision Redis, reconcile attempts, install software, or change deployment
settings. A status result from the running Auth image does not establish
the result for a different deployment candidate.

The report enumerates running Compose replicas on the pinned DEV host.
A successful Gateway health probe is one request to the ordinary HR
service name. It does not prove routing to all HR replicas. Clock samples
use the DEV host clock as a reference and account for probe duration.
They do not establish external time synchronization. Runtime feature
gates are evaluated using each image's installed config module.
An image without that module's feature gate reports `NOT_VERIFIED`.

The HR Replay Redis probe verifies the authenticated identity, pinned
server process, memory policy and exact epoch marker without using Lua
or writing keys. Its cross-replica comparison is emitted as a verdict only.
For the ERP queue Redis, `ACL DRYRUN` can demonstrate that the default
user would be allowed to write the replay marker, without performing
the write. Neither a positive read probe nor a denied dry-run establishes
complete ACL isolation. Redis failover, restart, credential rotation,
concurrent claims on the intended topology, and proof draining need a
separate synthetic rehearsal. Do not use AI admission Redis.

A persistent mount result checks Docker mount type and writability.
It does not establish survivability across host replacement. A capacity
snapshot is not monitoring. Before a pilot, approve retention and an
auditable rotation procedure. A starting proposal is 30 days for
pseudonymous events, an append-only collector, restricted read access
for designated HR Security reviewers, no balance data, and alerts before
the local file reaches its 1 MiB limit or the volume runs low. Establish
behavior on disk exhaustion and rotation in a disposable test. An HR
`ready` event confirms computation and audit persistence. It does not
confirm that Gateway reauthorized and delivered the response.

The ordinary DEV recovery migration gate still runs each existing
`migrate status` command and stops on a nonzero exit. Only the original
exit status and a fixed category are printed. Categories cover database
authentication, connectivity or TLS, URL or schema or access, migration
history, pending migrations, unavailable tooling, or unclassified errors.
Check the same candidate image if the running Auth image reports a
different result. Keep `DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS=true`.

If the running Auth image passes while the failed deployment candidate is
unclassified, the readiness workflow can also probe the staged candidate.
Provide the failed image's full build commit as `auth_candidate_sha` and
its archived registry digest as `auth_candidate_digest`. The probe checks
that the staged Compose tag still matches and that the tag and digest
identify the same already-local image. It uses the current staged DEV
Auth database URL and existing DEV network, starts only the packaged
Prisma 5.22.0 `migrate status` CLI, and prints fixed diagnostics. It does
not start Auth, pull an image, install Prisma, or modify the database.
If the staged tag, local digest or network no longer matches, the result
is `NOT_VERIFIED`. This verifies the packaged CLI against current staged
configuration. Even a pass cannot reconstruct historical configuration
or rule out a failure in the original deployment's npm or Compose launch.

The candidate probe reports separate execution boundaries:

| Stage                                  | Evidence                                                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `image-identity`                       | The staged tag and archived digest resolve to the same local image.                                                               |
| `container-creation`                   | Docker returned a valid disposable container ID.                                                                                  |
| `container-process`                    | The fixed shell in the container emitted its first marker.                                                                        |
| `working-directory` and `node-runtime` | The image directory matched the Auth workdir and a Node 20 subprocess exited successfully.                                        |
| `packaged-cli`                         | The CLI, package metadata, schema and migrations directory were readable or present as applicable, and Prisma was exactly 5.22.0. |
| `prisma-initialization`                | The packaged `migrate status --help` command completed successfully with the database URL removed.                                |
| `migrate-status`                       | `ENTERED` records the handoff to the status command. `PASS` requires exit zero, and `FAIL` requires an observed nonzero CLI exit. |

Docker creation and attach have separate deadlines. The probe removes its
disposable container on exit. A failure before the shell marker is classified
as startup failure only when Docker records a startup error. Unknown failures
remain unclassified. CLI output is held inside the probe and reduced to fixed
categories. The host prints only allowlisted stage markers, the attach exit
code and the final category. A failed attempt propagates its nonzero exit
to the workflow. A zero exit without a complete marker sequence is also a
failure. The initialization check makes no database
request. The sole database command remains `migrate status`.

When staged and running Auth can be compared, the candidate inventory reports
only whether their exact `DATABASE_URL` values match. It compares
one-use keyed digests in memory. A difference does not identify which URL
component differs. Neither URL nor either digest is logged.

After a nonzero status exit, the candidate can gather additional evidence
with its packaged Prisma Client. It sets and verifies a read-only transaction,
checks the `w_auth` namespace, and reads only migration names and completion
flags in `w_auth._prisma_migrations`. It reports safe categories for
connectivity, permissions, and migration metadata. No business or
employee rows are queried. `NAMES_MATCH` checks the recorded set of migration
names and completion state. It does not compare checksums, prove that
migration contents match, or overrule a nonzero `migrate status` exit.

### DEV migration inventory before an Auth schema rollout

The read-only inventory also accepts `migration_inventory=true` with the
readiness mode and exact Auth SHA and registry digest. It reports the
ordered migration files and recorded attempts with SHA-256 checksums,
including pending, divergent, incomplete and rolled-back entries. An
unexpected identifier, incomplete output or nonmatching staged pin leaves
the inventory unverified. The catalog section checks the named
AnalyticsReport table and indexes, including invalid indexes or objects
of the wrong type. Presence alone does not prove a partially applied
migration can be rerun safely.

The seven other ERP probes check their staged, already-local images in
the same inventory dispatch. An unavailable image or CLI is an evidence
gap. The existing ordinary deployment gate remains authoritative and
requires every service to pass. The inventory issues no schema changes,
migration repairs or seeds.

For a migration-bearing PR, identify the owning service and migration
files, review SQL against the verified DEV schema and ledger, and record
the approved rollout owner and recoverable backup or restore point before
deploying a candidate that depends on it. Keep recovery mode enabled
during separately authorized schema work. Apply only the reviewed pending
set, rerun migration status against the pinned image, and require all ERP
checks to pass before ordinary DEV rollout.
