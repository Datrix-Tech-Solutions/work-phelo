# Phase 9C isolated OpenAI connectivity diagnostic

This Node.js 20 CLI loads the existing compiled Responses adapter directly. It is separate from the application, Gateway, conversation routes, deployment workflow, and Phase 9B runtime. The diagnostic does not enable inference in any environment. No credentials or external requests are needed for local verification.

## Run the dry proof

From the isolated repository checkout:

```sh
npm run build --workspace=apps/ai-service
node scripts/ai-openai-connectivity.cjs
node scripts/ai-openai-connectivity.cjs --dry-run
node --test scripts/ai-openai-connectivity.spec.cjs
```

Both invocations default to the same synthetic provider response. They send zero network requests, read no credential or approval file, and leave no operation receipts. The adapter still performs its normal request checks, bounded response parsing, schema validation, and usage normalization. The CLI evaluates the exact approved-answer string separately.

The fixture is the external catalog entry getting-started in workphelo-product-guidance-v1. Its question is “How do I get started with WorkPhelo?” Its fixed answer is “Sign in with your tenant account. Your administrator controls module access and permissions. Choose an enabled module from navigation; contact your administrator if access is unavailable.” No organization identifier, tenant record, employee record, or conversation content enters the envelope.

- Content SHA-256: 34d6446cce2f8c2cdc6e0070e5a60ed141dc3adb69545f1fe7f3ad2fc415c163
- 709-byte serialized request SHA-256: d9be2789618163b9cf888aadf2e2b124aab2a33933eb9a4cbf8e9e2a9097a8c5
- Fixed request: POST https://api.openai.com/v1/responses with gpt-6-luna, 128 maximum output tokens, store=false, no tools, no history, no streaming, and no background execution. The diagnostic uses an eight-second total deadline, an exact body digest, a 2 KiB request bound, and a 16 KiB response bound.

HTTP success, valid structured output, and exact-answer acceptance are three separate fields. Evidence contains sanitized status, bounded request and response IDs when recognized, reported usage or explicit unknown, and a fixed error code. The dry run labels the evidence SIMULATED and reports zero network attempts. No output includes the bearer, request body, raw returned answer, stack trace, or billing estimate.

## Live mode is locked

The checked-in live approval pin is unset. The --live flag, environment key, or a file alone cannot unlock it. Completing a dry run does not approve the fixture for external disclosure. Phase 3 remains the source of external Product approval, and the existing getting-started entry remains pending.

The intended authorization is for **one** host-local operation. A later, separately reviewed approval must pin the SHA-256 of the exact root-controlled, read-only /etc/workphelo-openai-connectivity/approval.json artifact. That artifact must contain purpose workphelo-openai-connectivity-once-v1, operationId, projectId, the fixed endpoint, model, both content digests, and a bounded notBeforeMs/expiresAtMs window of at most five minutes. The hash pin is a reviewed code value rather than a supplied CLI or environment option. The CLI permits no request-body, model, path, or endpoint arguments.

The intended credential is a dedicated, least-privilege project key injected into the process from an approved secret store as WORKPHELO_OPENAI_DIAGNOSTIC_API_KEY. The administrator should verify project identity, active billing, exact model and Structured Outputs entitlement, project data-handling and retention controls, and the effective token rates and spending limit. The key and project must match. No credential belongs in this runbook, the approval artifact, a command argument, or a test log.

After approval and credential verification, the worker must atomically create and fsync a claim in the fixed /var/lib/workphelo-openai-connectivity directory before opening a connection. The directory must already exist, be owned by the execution identity, and have mode 0700. Use a persistent directory and retain the claim after any failure. Concurrent or repeated attempts for the same operation ID are denied while the receipt survives. After first invocation, timeout, reset, invalid output, or a lost response can leave the result UNKNOWN. The receipt is never removed or used to authorize a retry. The transport takes one direct hostname-validated TLS connection, with redirects, retries, pooling, and address/model fallback disabled.

The receipt is a host-local safeguard. Host replacement, filesystem restore, deletion by an administrator, or rerouting the diagnostic to another host can remove its protection. It does not provide the production probe's coordinated runtime controls, durable financial hold, or independent cross-restore authority. Finance must settle unknown usage or cost independently of the diagnostic receipt.

## Checklist for one later paid request

1. Obtain genuine Phase 3 Product approval for the exact external disclosure. Independently approve the destination, fixed envelope, project, model, time window, one operation ID, and budget with Product, Security/Privacy, and Finance.
2. Have the OpenAI project administrator verify the dedicated project, billing, model entitlement, data controls, and effective pricing. Provision the least-privilege Responses credential through the approved secret provider only after separate approval.
3. Review and pin the exact approval artifact in a separately authorized change. Confirm a single isolated operator and host, the durable receipt directory, and no eligible previous claim.
4. Run dry checks first. After the separate written go-ahead for one call, execute once. Retain the claim and sanitized outcome, revoke the scoped credential, and reconcile usage. Stop if any evidence is missing or uncertain. No automatic replacement or retry is authorized.
