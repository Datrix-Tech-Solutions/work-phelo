# Phase 9C isolated OpenAI connectivity diagnostic

This Node.js 24 LTS CLI loads the existing compiled Responses adapter directly. It runs outside the WorkPhelo application and has no Gateway, conversation, or deployment integration.

## Offline verification

From the isolated repository checkout using Node.js 24 LTS:

```sh
PATH="$(dirname "$VERIFIED_NODE20"):$PATH" npm run build --workspace=apps/ai-service
env -i "$VERIFIED_NODE20" scripts/ai-openai-connectivity.cjs --dry-run
env -i "$VERIFIED_NODE20" --test scripts/ai-openai-connectivity.spec.cjs
```

The no-argument invocation and `--dry-run` still simulate the original WorkPhelo `getting-started` fixture. The 709-byte envelope digest is `d9be2789618163b9cf888aadf2e2b124aab2a33933eb9a4cbf8e9e2a9097a8c5`. The CLI reports `SIMULATED`, zero network attempts, and separate HTTP, structured-output, and exact-answer results. It reads no approval file, host identity, credential, or operation receipt. The tests use synthetic evidence and injected transports.

## Fixed synthetic live diagnostic

The sole candidate for a paid call asks “What is the connectivity check response?” and expects “Connectivity check passed.” The CLI uses these compiled-in strings and accepts no caller-supplied prompt, model, endpoint, or fixture selection. The live path does not load the Product Guidance catalog. Phase 3 still governs external disclosure of Product Guidance, and the diagnostic grants no Product disclosure approval.

- Purpose `workphelo-openai-synthetic-connectivity-once-v1`
- Content SHA-256 `d0917dc676fb53bb4744021da137ee451cd56608b8773bd63f5bc81d9cb50c33`, over the UTF-8 JSON array of purpose, question, and answer
- Exact 552-byte request SHA-256 `ab859f67ebee7d19ca0b3ba044e2da69d526970ae717e7da8221f0ef4a898932`
- Fixed `POST https://api.openai.com/v1/responses` using `gpt-6-luna`, an eight-second deadline, a 128-token output cap, a 2 KiB request bound, and a 16 KiB response bound
- Strict structured JSON output, `store:false`, no tools, history, streaming, background execution, tenant records, or employee records

## Authorization and project evidence

The checked-in live pin is unset. No argument, artifact, or environment variable can unlock this checkout. A future separately reviewed build must pin the SHA-256 of the exact artifact bytes. The artifact must be a JSON object with exactly these fields.

| Field                                          | Required evidence or value                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `purpose`                                      | Fixed synthetic purpose above                                                                                |
| `operationId`                                  | A unique ID assigned to this single call                                                                     |
| `projectId`                                    | The approved OpenAI project ID used in the `OpenAI-Project` header                                           |
| `endpoint`, `model`                            | The fixed Responses URL and model above                                                                      |
| `contentSha256`, `envelopeSha256`              | The exact two synthetic digests above                                                                        |
| `hostSha256`                                   | SHA-256 of the named Mac’s lowercased `IOPlatformUUID`, with no trailing newline                             |
| `executionUid`                                 | The named non-root macOS operator’s numeric UID                                                              |
| `credentialSha256`, `credentialAttestationRef` | SHA-256 of the exact dedicated key and an opaque reference to its independently verified private attestation |
| `notBeforeMs`, `expiresAtMs`                   | Unix epoch milliseconds, defining a window of at most five minutes with an exclusive end                     |

An independent reviewer must verify the operator, host, project, exact payload, limits, and private credential attestation before accepting the artifact and its pin. The credential attestation must identify the key as belonging to that project. A fingerprint only detects substitution of the reviewed credential. It cannot authenticate project ownership. The CLI verifies the pinned reference and digest locally. It does not fetch the attestation or verify its provenance online. Keep the artifact and credential fingerprint private. Never put the key in the artifact, code, arguments, or logs.

The project administrator must verify entitlement for `gpt-6-luna` Responses and Structured Outputs, the actual project service tier, eligibility for the fixed endpoint, residency and retention settings, billing and spend controls, and a dedicated restricted key in the approved secret store. The CLI inherits the project service tier and has no provider-side input-token cap. Its 2,048-input-token limit validates reported usage after submission. Finance must verify current rates for the exact envelope, approve the USD ceiling, and name an independent reconciler. `store:false` alone does not establish Zero Data Retention.

## One-call macOS procedure after separate authorization

The fixed paths use the standard macOS aliases from `/etc` and `/var` to `/private/etc` and `/private/var`. Operations verifies the hardware UUID hash and execution UID on the named host. The CLI checks Darwin and matching real and effective UIDs, reads the UUID via the fixed `/usr/sbin/ioreg` executable, and compares its digest and UID before reading the key. Use an isolated non-root operator and persistent local storage.

With the reviewed artifact staged at the path named by `REVIEWED_APPROVAL_JSON`, these are first-setup commands. If either directory exists, inspect it and preserve existing claims.

```sh
sudo /bin/mkdir -m 0755 /private/etc/workphelo-openai-connectivity
sudo /usr/bin/install -o root -g wheel -m 0444 \
  "$REVIEWED_APPROVAL_JSON" /private/etc/workphelo-openai-connectivity/approval.json
sudo /bin/mkdir -m 0700 /private/var/lib/workphelo-openai-connectivity
sudo /usr/sbin/chown "$(/usr/bin/id -u):$(/usr/bin/id -g)" \
  /private/var/lib/workphelo-openai-connectivity
sudo /usr/bin/shasum -a 256 /private/etc/workphelo-openai-connectivity/approval.json
```

Compare the file hash with the independently reviewed pin. Verify that the operation has no existing claim and the clock is correct. After separate written execution authorization, have the approved secret-store launcher inject the project key into the child environment as `WORKPHELO_OPENAI_DIAGNOSTIC_API_KEY`. As the named non-root operator, run exactly once within the reviewed validity window.

```sh
"$VERIFIED_NODE20" "$REVIEWED_CHECKOUT/scripts/ai-openai-connectivity.cjs" --live
```

The CLI creates and syncs the exclusive operation claim before connecting. It rechecks the deadline and approved bytes before transport. Requests use one hostname-validated TLS connection with redirects, pooling, retry, and fallback disabled. A timeout, reset, invalid response, or lost acknowledgement can leave `UNKNOWN`, with usage and cost unknown. Keep the claim and available sanitized evidence, revoke the credential, and have Finance reconcile the project, execution window, and request or response IDs if available. No result authorizes a second attempt.

The claim blocks another invocation only while it survives on the same host. Host or filesystem restore, administrator deletion, and moving the operation to another host are outside the receipt guarantee. The hardware hash identifies the configured Mac and provides no hardware-backed attestation against a privileged host operator. The artifact has no online revocation check, and expiry cannot retract bytes already submitted.
