import { KeyRingConfigurationError, parseEncryptionKeys } from '../encryption/key-ring.config';
import { parseFingerprintKeys } from '../persistence/submission-fingerprint.service';
import { parseVerificationKeys } from '../request-integrity/verification-keys';

export const DEV_LIVE_PROJECT = 'proj_7rmM2YsAWT2cG22kfp0e5p42';

export type DevLivePilotPolicy = Readonly<{
  revision: number;
  budgetMicros: number;
  principals: readonly Readonly<{ tenantId: string; userId: string }>[];
  entries: readonly Readonly<{ entryId: string; envelopeSha256: string }>[];
}> &
  (
    | Readonly<{ mode: 'persistent'; tenantBeta?: true }>
    | Readonly<{ mode?: never; tenantBeta?: never; validFromMs: number; expiresAtMs: number }>
  );

export function isDevPilotPrincipal(
  policy: DevLivePilotPolicy | undefined,
  tenantId: string,
  userId: string,
  now = Date.now(),
): boolean {
  return (
    !!policy &&
    isDevPilotPolicyActive(policy, now) &&
    policy.principals.some((entry) => entry.tenantId === tenantId && entry.userId === userId)
  );
}

export function isDevPilotPolicyActive(policy: DevLivePilotPolicy, now = Date.now()): boolean {
  return policy.mode === 'persistent' || (policy.validFromMs <= now && now < policy.expiresAtMs);
}

function parseDevLivePolicy(raw: unknown): DevLivePilotPolicy {
  const invalid = () => new RuntimeConfigurationError('AI_DEV_LIVE_PILOT_POLICY');
  if (typeof raw !== 'string') throw invalid();
  const policyBytes = Buffer.byteLength(raw);
  if (policyBytes > 5120) throw invalid();
  const exact = (value: unknown, keys: string[]): value is Record<string, unknown> =>
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === keys.sort().join(',');
  const id = (value: unknown): value is string =>
    typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
  const positive = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  const fields = ['revision', 'budgetMicros', 'principals', 'entries'];
  const beta =
    exact(value, [...fields, 'mode', 'tenantBeta']) &&
    value.mode === 'persistent' &&
    value.tenantBeta === true;
  const persistent = beta || (exact(value, [...fields, 'mode']) && value.mode === 'persistent');
  const timeBound =
    exact(value, [...fields, 'validFromMs', 'expiresAtMs']) &&
    positive(value.validFromMs) &&
    positive(value.expiresAtMs) &&
    value.expiresAtMs > value.validFromMs &&
    value.expiresAtMs - value.validFromMs <= 8 * 3600_000;
  if (
    (!persistent && (!timeBound || policyBytes > 4096)) ||
    !exact(
      value,
      persistent
        ? [...fields, 'mode', ...(beta ? ['tenantBeta'] : [])]
        : [...fields, 'validFromMs', 'expiresAtMs'],
    ) ||
    !positive(value.revision) ||
    value.revision > 2_147_483_647 ||
    !positive(value.budgetMicros) ||
    value.budgetMicros > (persistent ? 100_000 : 10_000) ||
    !Array.isArray(value.principals) ||
    value.principals.length < 1 ||
    value.principals.length > 10 ||
    !Array.isArray(value.entries) ||
    value.entries.length < 1 ||
    value.entries.length > (persistent ? 37 : 4)
  )
    throw invalid();
  const principals = value.principals.map((item: unknown) => {
    if (!exact(item, ['tenantId', 'userId']) || !id(item.tenantId) || !id(item.userId))
      throw invalid();
    return Object.freeze({ tenantId: item.tenantId, userId: item.userId });
  });
  const entries = value.entries.map((item: unknown) => {
    if (
      !exact(item, ['entryId', 'envelopeSha256']) ||
      !id(item.entryId) ||
      typeof item.envelopeSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(item.envelopeSha256)
    )
      throw invalid();
    return Object.freeze({ entryId: item.entryId, envelopeSha256: item.envelopeSha256 });
  });
  if (
    (!beta && new Set(principals.map(({ tenantId }) => tenantId)).size > 1) ||
    new Set(principals.map(({ tenantId, userId }) => JSON.stringify([tenantId, userId]))).size !==
      principals.length ||
    new Set(entries.map(({ entryId }) => entryId)).size !== entries.length
  )
    throw invalid();
  return Object.freeze({
    revision: value.revision,
    ...(persistent
      ? { mode: 'persistent' as const, ...(beta ? { tenantBeta: true as const } : {}) }
      : { validFromMs: value.validFromMs as number, expiresAtMs: value.expiresAtMs as number }),
    budgetMicros: value.budgetMicros,
    principals: Object.freeze(principals),
    entries: Object.freeze(entries),
  });
}

export interface AiRuntimeConfig {
  NODE_ENV: 'development' | 'test' | 'production';
  DEPLOY_ENV?: 'dev';
  AI_PROVIDER: 'mock';
  AI_DEV_LIVE_PILOT_ENABLED: boolean;
  AI_DEV_LIVE_PILOT_POLICY?: DevLivePilotPolicy;
  AI_DEV_OPENAI_API_KEY?: string;
  AI_ENABLED: boolean;
  AI_MOCK_ENABLED: boolean;
  AI_INTERNAL_DEMO_ENABLED: boolean;
  AI_RUNTIME_SCOPE?: 'isolated-demo';
  AI_SERVICE_PORT: number;
  AI_REQUEST_TIMEOUT_MS: number;
  AI_POLICY_VERSION: string;
  AI_AUTHENTICATED_ROUTES_ENABLED: boolean;
  JWT_SECRET?: string;
  AI_PERSISTENCE_ENABLED: boolean;
  DATABASE_URL?: string;
  AI_MESSAGE_ENCRYPTION_ENABLED: boolean;
  AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID?: string;
  AI_MESSAGE_ENCRYPTION_KEYS?: string;
  AI_MESSAGE_OPERATIONS_ENABLED: boolean;
  AI_FINGERPRINT_ACTIVE_KEY_ID?: string;
  AI_FINGERPRINT_KEYS?: string;
  AI_RETENTION_CLEANUP_ENABLED: boolean;
  AI_RETENTION_SCHEDULER_ENABLED: boolean;
  AI_CLEANUP_BATCH_SIZE: number;
  AI_CLEANUP_RECEIPT_BATCH_SIZE: number;
  AI_CLEANUP_NONCE_BATCH_SIZE: number;
  AI_CLEANUP_INTERVAL_MS: number;
  AI_REQUEST_VERIFICATION_ENABLED: boolean;
  AI_REQUEST_VERIFICATION_KEYS?: string;
  AI_CONVERSATION_HTTP_ENABLED: boolean;
  AI_RESOURCE_SAFEGUARDS_ENABLED: boolean;
  AI_METADATA_OWNER_RECEIPT_LIMIT: number;
  AI_METADATA_TENANT_RECEIPT_LIMIT: number;
  AI_METADATA_OWNER_NONCE_LIMIT: number;
  AI_METADATA_TENANT_NONCE_LIMIT: number;
  AI_METADATA_BACKLOG_GRACE_SECONDS: number;
}

export class RuntimeConfigurationError extends Error {
  constructor(name: string) {
    super(`Invalid or missing AI runtime configuration: ${name}`);
    this.name = 'RuntimeConfigurationError';
  }
}

function booleanValue(env: Record<string, unknown>, name: string): boolean {
  const value = env[name];
  if (value === undefined) return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new RuntimeConfigurationError(name);
}

function integerValue(
  env: Record<string, unknown>,
  name: string,
  fallback: number,
  maximum: number,
): number {
  const value = env[name];
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.trim() !== value || !/^[1-9]\d*$/.test(value)) {
    throw new RuntimeConfigurationError(name);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new RuntimeConfigurationError(name);
  }
  return parsed;
}

export function parseRuntimeEnv(env: Record<string, unknown>): AiRuntimeConfig {
  const nodeEnv = env.NODE_ENV;
  if (typeof nodeEnv !== 'string' || !['development', 'test', 'production'].includes(nodeEnv)) {
    throw new RuntimeConfigurationError('NODE_ENV');
  }
  if (env.AI_PROVIDER !== 'mock') {
    throw new RuntimeConfigurationError('AI_PROVIDER');
  }
  const policy = env.AI_POLICY_VERSION;
  if (
    typeof policy !== 'string' ||
    policy.trim() !== policy ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(policy)
  ) {
    throw new RuntimeConfigurationError('AI_POLICY_VERSION');
  }
  const enabled = booleanValue(env, 'AI_ENABLED');
  const mockEnabled = booleanValue(env, 'AI_MOCK_ENABLED');
  const authenticatedRoutes = booleanValue(env, 'AI_AUTHENTICATED_ROUTES_ENABLED');
  const secret = env.JWT_SECRET;
  const persistenceEnabled = booleanValue(env, 'AI_PERSISTENCE_ENABLED');
  const encryptionEnabled = booleanValue(env, 'AI_MESSAGE_ENCRYPTION_ENABLED');
  const operationsEnabled = booleanValue(env, 'AI_MESSAGE_OPERATIONS_ENABLED');
  const cleanupEnabled = booleanValue(env, 'AI_RETENTION_CLEANUP_ENABLED');
  const schedulerEnabled = booleanValue(env, 'AI_RETENTION_SCHEDULER_ENABLED');
  const verificationEnabled = booleanValue(env, 'AI_REQUEST_VERIFICATION_ENABLED');
  const conversationHttpEnabled = booleanValue(env, 'AI_CONVERSATION_HTTP_ENABLED');
  const demoEnabled = booleanValue(env, 'AI_INTERNAL_DEMO_ENABLED');
  if (
    demoEnabled &&
    (nodeEnv === 'production' ||
      env.AI_RUNTIME_SCOPE !== 'isolated-demo' ||
      !enabled ||
      !mockEnabled ||
      !conversationHttpEnabled)
  )
    throw new RuntimeConfigurationError('AI_INTERNAL_DEMO_ENABLED/AI_RUNTIME_SCOPE');
  const livePilot = booleanValue(env, 'AI_DEV_LIVE_PILOT_ENABLED');
  if (livePilot) {
    const invalid = (field: string) =>
      new RuntimeConfigurationError(`AI_DEV_LIVE_PILOT_ENABLED/${field}`);
    if (env.DEPLOY_ENV !== 'dev') throw invalid('DEPLOY_ENV');
    if (demoEnabled || enabled || mockEnabled) throw invalid('EXECUTION_FLAGS');
    if (!conversationHttpEnabled) throw invalid('AI_CONVERSATION_HTTP_ENABLED');
    if (!cleanupEnabled) throw invalid('AI_RETENTION_CLEANUP_ENABLED');
    if (!schedulerEnabled) throw invalid('AI_RETENTION_SCHEDULER_ENABLED');
    if (env.AI_DEV_OPENAI_PROJECT !== DEV_LIVE_PROJECT) throw invalid('AI_DEV_OPENAI_PROJECT');
    if (
      typeof env.AI_DEV_OPENAI_API_KEY !== 'string' ||
      !/^[!-~]{1,512}$/.test(env.AI_DEV_OPENAI_API_KEY)
    )
      throw invalid('AI_DEV_OPENAI_API_KEY');
  }
  const pilotPolicy = livePilot ? parseDevLivePolicy(env.AI_DEV_LIVE_PILOT_POLICY) : undefined;
  const safeguards = booleanValue(env, 'AI_RESOURCE_SAFEGUARDS_ENABLED');
  if (safeguards && !persistenceEnabled)
    throw new RuntimeConfigurationError('AI_RESOURCE_SAFEGUARDS_ENABLED');
  if (
    conversationHttpEnabled &&
    ((nodeEnv === 'production' && !livePilot) ||
      !safeguards ||
      !authenticatedRoutes ||
      !persistenceEnabled ||
      !encryptionEnabled ||
      !operationsEnabled ||
      !verificationEnabled)
  )
    throw new RuntimeConfigurationError('AI_CONVERSATION_HTTP_ENABLED');
  if (verificationEnabled) {
    if (!persistenceEnabled || !authenticatedRoutes)
      throw new RuntimeConfigurationError('AI_REQUEST_VERIFICATION_ENABLED');
    try {
      for (const key of parseVerificationKeys(env)) key.material.fill(0);
    } catch {
      throw new RuntimeConfigurationError('AI_REQUEST_VERIFICATION_KEYS');
    }
  }
  if (
    (cleanupEnabled && (!persistenceEnabled || (nodeEnv === 'production' && !livePilot))) ||
    (schedulerEnabled && !cleanupEnabled)
  )
    throw new RuntimeConfigurationError(
      'AI_RETENTION_CLEANUP_ENABLED/AI_RETENTION_SCHEDULER_ENABLED',
    );
  const cleanupInterval = integerValue(env, 'AI_CLEANUP_INTERVAL_MS', 60000, 3600000);
  if (cleanupInterval < 1000) throw new RuntimeConfigurationError('AI_CLEANUP_INTERVAL_MS');
  if (operationsEnabled) {
    if (!persistenceEnabled || !encryptionEnabled)
      throw new RuntimeConfigurationError('AI_MESSAGE_OPERATIONS_ENABLED');
    try {
      const parsed = parseFingerprintKeys(env);
      for (const { material } of parsed.keys) material.fill(0);
    } catch {
      throw new RuntimeConfigurationError('AI_FINGERPRINT_KEYS/AI_FINGERPRINT_ACTIVE_KEY_ID');
    }
  }
  if (encryptionEnabled) {
    try {
      const parsed = parseEncryptionKeys(env);
      for (const { material } of parsed.keys) material.fill(0);
    } catch (error) {
      throw new RuntimeConfigurationError(
        error instanceof KeyRingConfigurationError ? error.field : 'AI_MESSAGE_ENCRYPTION_KEYS',
      );
    }
  }
  if (persistenceEnabled) {
    try {
      if (typeof env.DATABASE_URL !== 'string') throw new Error();
      const url = new URL(env.DATABASE_URL);
      if (
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        !url.hostname ||
        !url.username ||
        url.pathname.length < 2 ||
        url.searchParams.getAll('schema').length !== 1 ||
        url.searchParams.get('schema') !== 'ai' ||
        url.searchParams.has('options')
      )
        throw new Error();
    } catch {
      throw new RuntimeConfigurationError('DATABASE_URL');
    }
  }
  if (
    authenticatedRoutes &&
    (typeof secret !== 'string' || !secret.trim() || secret !== secret.trim())
  ) {
    throw new RuntimeConfigurationError('JWT_SECRET');
  }
  // Neither flag can enable mock execution in a production process.
  if (nodeEnv === 'production' && (enabled || mockEnabled)) {
    throw new RuntimeConfigurationError('AI_ENABLED/AI_MOCK_ENABLED');
  }
  return {
    NODE_ENV: nodeEnv as AiRuntimeConfig['NODE_ENV'],
    AI_PROVIDER: 'mock',
    AI_DEV_LIVE_PILOT_ENABLED: livePilot,
    ...(pilotPolicy
      ? {
          DEPLOY_ENV: 'dev' as const,
          AI_DEV_LIVE_PILOT_POLICY: pilotPolicy,
          AI_DEV_OPENAI_API_KEY: env.AI_DEV_OPENAI_API_KEY as string,
        }
      : {}),
    AI_ENABLED: enabled,
    AI_MOCK_ENABLED: mockEnabled,
    AI_INTERNAL_DEMO_ENABLED: demoEnabled,
    ...(demoEnabled ? { AI_RUNTIME_SCOPE: 'isolated-demo' as const } : {}),
    AI_SERVICE_PORT: integerValue(env, 'AI_SERVICE_PORT', 4011, 65535),
    AI_REQUEST_TIMEOUT_MS: integerValue(env, 'AI_REQUEST_TIMEOUT_MS', 5000, 25000),
    AI_POLICY_VERSION: policy,
    AI_AUTHENTICATED_ROUTES_ENABLED: authenticatedRoutes,
    ...(authenticatedRoutes ? { JWT_SECRET: secret as string } : {}),
    AI_PERSISTENCE_ENABLED: persistenceEnabled,
    ...(persistenceEnabled ? { DATABASE_URL: env.DATABASE_URL as string } : {}),
    AI_MESSAGE_ENCRYPTION_ENABLED: encryptionEnabled,
    AI_MESSAGE_OPERATIONS_ENABLED: operationsEnabled,
    AI_RETENTION_CLEANUP_ENABLED: cleanupEnabled,
    AI_RETENTION_SCHEDULER_ENABLED: schedulerEnabled,
    AI_REQUEST_VERIFICATION_ENABLED: verificationEnabled,
    AI_CONVERSATION_HTTP_ENABLED: conversationHttpEnabled,
    AI_RESOURCE_SAFEGUARDS_ENABLED: safeguards,
    AI_METADATA_OWNER_RECEIPT_LIMIT: integerValue(
      env,
      'AI_METADATA_OWNER_RECEIPT_LIMIT',
      432002,
      432002,
    ),
    AI_METADATA_TENANT_RECEIPT_LIMIT: integerValue(
      env,
      'AI_METADATA_TENANT_RECEIPT_LIMIT',
      4320020,
      4320020,
    ),
    AI_METADATA_OWNER_NONCE_LIMIT: integerValue(env, 'AI_METADATA_OWNER_NONCE_LIMIT', 256, 256),
    AI_METADATA_TENANT_NONCE_LIMIT: integerValue(env, 'AI_METADATA_TENANT_NONCE_LIMIT', 4096, 4096),
    AI_METADATA_BACKLOG_GRACE_SECONDS: integerValue(
      env,
      'AI_METADATA_BACKLOG_GRACE_SECONDS',
      120,
      3600,
    ),
    ...(verificationEnabled
      ? { AI_REQUEST_VERIFICATION_KEYS: env.AI_REQUEST_VERIFICATION_KEYS as string }
      : {}),
    AI_CLEANUP_BATCH_SIZE: integerValue(env, 'AI_CLEANUP_BATCH_SIZE', 25, 100),
    AI_CLEANUP_RECEIPT_BATCH_SIZE: integerValue(
      env,
      'AI_CLEANUP_RECEIPT_BATCH_SIZE',
      integerValue(env, 'AI_CLEANUP_BATCH_SIZE', 25, 100),
      100,
    ),
    AI_CLEANUP_NONCE_BATCH_SIZE: integerValue(
      env,
      'AI_CLEANUP_NONCE_BATCH_SIZE',
      integerValue(env, 'AI_CLEANUP_BATCH_SIZE', 25, 100),
      1000,
    ),
    AI_CLEANUP_INTERVAL_MS: cleanupInterval,
    ...(operationsEnabled
      ? {
          AI_FINGERPRINT_ACTIVE_KEY_ID: env.AI_FINGERPRINT_ACTIVE_KEY_ID as string,
          AI_FINGERPRINT_KEYS: env.AI_FINGERPRINT_KEYS as string,
        }
      : {}),
    ...(encryptionEnabled
      ? {
          AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID: env.AI_MESSAGE_ENCRYPTION_ACTIVE_KEY_ID as string,
          AI_MESSAGE_ENCRYPTION_KEYS: env.AI_MESSAGE_ENCRYPTION_KEYS as string,
        }
      : {}),
  };
}
