import { listDevLiveGuidance } from './inference/dev-live-guidance';
import 'reflect-metadata';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'node:os';
import fs from 'node:fs/promises';
import { checkDevEgress } from './config/dev-egress-gate';
import { createHash } from 'crypto';
import { execFileSync, spawnSync } from 'child_process';
import { createServer, Server } from 'http';
import { join } from 'path';
import cookieParser from 'cookie-parser';
import { RequestHandler } from 'express';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { isDevPilotPrincipal, parseRuntimeEnv } from './config/runtime-env';
import { AI_CLIENT_FACTORY } from './persistence/ai-database.service';
import { INFERENCE_PROVIDER } from './inference/inference-provider';
import { PRODUCT_GUIDANCE_CATALOG } from './inference/demo-guidance';
import * as guidance from './guidance/guidance-catalog';
import * as outbound from './inference/outbound-execution';

// Jest loads actual Gateway source without making it part of AI's production rootDir.
const loadGateway = require;
const { ProxyController } = loadGateway('../../api-gateway/src/proxy/proxy.controller') as {
  ProxyController: Type<object>;
};
const { AiRateAdmission } = loadGateway('../../api-gateway/src/proxy/ai-rate-admission') as {
  AiRateAdmission: Type<object>;
};
const { aiConversationJsonBoundary } = loadGateway(
  '../../api-gateway/src/proxy/ai-conversation-body',
) as {
  aiConversationJsonBoundary: () => RequestHandler;
};

const root = join(__dirname, '../../..');
const script = readFileSync(join(root, '.github/scripts/deploy-dev.sh'), 'utf8');
const secret = 'synthetic-dev-eligibility-secret';
function deployedAiEnv(): Record<string, string> {
  const block = script
    .split('write_env_file "${DEPLOY_PATH}/apps/ai-service/.env.dev"')[1]
    .split('\n\n')[0];
  return Object.fromEntries(
    [...block.matchAll(/"([A-Z_]+)=([^"\n]*)"/g)].map((match) => [
      match[1],
      match[2]
        .replace('${JWT_SECRET}', secret)
        .replace('${ai_live}', 'false')
        .replace('${DEPLOY_ENV}', 'dev'),
    ]),
  );
}

const pilotCompose = readFileSync(
  join(root, 'infrastructure/docker-compose.dev-ai-pilot.yml'),
  'utf8',
);
function pilotService(name: string): string {
  return pilotCompose.split(`\n  ${name}:\n`)[1].split(/\n(?= {2}[-\w]+:|[a-z]+:)/)[0];
}
function pilotServiceEnv(name: string, supplied: Record<string, string>) {
  const block = pilotService(name)
    .split('\n    environment:\n')[1]
    .split(/\n(?= {4}[-\w]+:)/)[0];
  return Object.fromEntries(
    [...block.matchAll(/^ {6}([A-Z_]+): (.*)$/gm)].map(([, key, value]) => [
      key,
      value
        .replace(/^'(.*)'$/, '$1')
        .replace(
          /\$\{([A-Z_]+):([-?])([^}]*)}/g,
          (_match, label: string, op: string, fallback: string) =>
            supplied[label] ?? (op === '-' ? fallback : ''),
        ),
    ]),
  );
}

describe('standalone DEV live pilot deployment contract', () => {
  const { devLivePilotEnabled, parseAiSigningConfig } = loadGateway(
    '../../api-gateway/src/proxy/ai-request-integrity',
  ) as {
    devLivePilotEnabled: (env: Record<string, string>) => boolean;
    parseAiSigningConfig: (env: Record<string, string>) => { enabled: boolean; keyId?: string };
  };

  it('opts every service in explicitly and exposes only one loopback listener', () => {
    expect(pilotCompose).toMatch(/^name: workphelo-dev-ai-pilot$/m);
    for (const name of ['pilot-gateway', 'pilot-ai', 'pilot-redis', 'pilot-postgres']) {
      expect(pilotService(name)).toContain('profiles: [pilot]');
      expect(pilotService(name)).toContain("restart: 'no'");
      expect(pilotService(name)).not.toMatch(/^ {4}(?:network_mode|privileged|env_file):/m);
    }
    expect(pilotCompose.match(/^ {4}ports:$/gm)).toHaveLength(1);
    expect(pilotService('pilot-gateway')).toContain("'127.0.0.1:4110:4000'");
    expect(pilotService('pilot-gateway')).toContain('networks: [pilot-private, dev-auth]');
    for (const name of ['pilot-ai', 'pilot-redis', 'pilot-postgres']) {
      expect(pilotService(name)).toContain('networks: [pilot-private]');
      expect(pilotService(name)).not.toMatch(/^ {4}(?:ports|extra_hosts):/m);
    }
    expect(pilotCompose).toMatch(/pilot-private:\n {4}internal: true/);
    expect(pilotCompose).toMatch(/dev-auth:\n {4}external: true\n {4}name: workphelo-dev-network/);
    expect(pilotService('pilot-redis')).toMatch(/--maxmemory,\s+64mb,/);
    expect(pilotService('pilot-redis')).toMatch(/--maxmemory-policy,\s+noeviction,/);
    expect(pilotService('pilot-redis')).toMatch(/--aclfile,\s+\/run\/secrets\/pilot-redis-acl,/);
    expect(pilotService('pilot-postgres')).toContain('POSTGRES_DB: workphelo_ai_dev_pilot');
    expect(script).not.toContain('docker-compose.dev-ai-pilot.yml');
  });

  it('retains disabled startup defaults and does not share provider credentials with Gateway', () => {
    const supplied = { DEV_AI_PILOT_JWT_SECRET: secret };
    const gateway = pilotServiceEnv('pilot-gateway', supplied);
    const ai = pilotServiceEnv('pilot-ai', supplied);
    expect(parseAiSigningConfig(gateway)).toEqual({ enabled: false });
    expect(devLivePilotEnabled(gateway)).toBe(false);
    expect(parseRuntimeEnv(ai)).toMatchObject({
      NODE_ENV: 'development',
      AI_AUTHENTICATED_ROUTES_ENABLED: true,
      AI_DEV_LIVE_PILOT_ENABLED: false,
      AI_CONVERSATION_HTTP_ENABLED: false,
      AI_PERSISTENCE_ENABLED: false,
    });
    expect(gateway).toMatchObject({
      DEPLOY_ENV: 'dev',
      AUTH_SERVICE_URL: 'http://auth-service:4001',
      AI_SERVICE_URL: 'http://pilot-ai:4011',
      ALLOWED_ORIGINS: 'https://dev-app.workphelo.com',
      HR_SERVICE_URL: 'http://127.0.0.1:1',
      NOTIFICATION_SERVICE_URL: 'http://127.0.0.1:1',
    });
    expect(gateway).not.toHaveProperty('AI_DEV_OPENAI_API_KEY');
    expect(gateway).not.toHaveProperty('DATABASE_URL');
    expect(ai).not.toHaveProperty('AI_REQUEST_SIGNING_KEY');
    expect(ai).not.toHaveProperty('AI_ADMISSION_KEY_HMAC_SECRET');
    expect(ai.AI_DEV_OPENAI_API_KEY).toBe('');
    expect(ai.AI_DEV_OPENAI_PROJECT).toBe('proj_7rmM2YsAWT2cG22kfp0e5p42');
    expect(ai.DATABASE_URL).toBe(
      'postgresql://pilot_app:@pilot-postgres:5432/workphelo_ai_dev_pilot?schema=ai',
    );
  });

  it('binds distinct synthetic key rings under one opt-in and keeps production mode closed', () => {
    const key = (fill: number) => {
      const bytes = Buffer.alloc(32, fill);
      return {
        id: createHash('sha256').update(bytes).digest('hex'),
        key: bytes.toString('base64'),
      };
    };
    const signing = key(51),
      encryption = key(52),
      fingerprint = key(53),
      admission = key(54);
    const now = Date.now();
    const supplied = {
      DEV_AI_PILOT_ENABLED: 'true',
      DEV_AI_PILOT_JWT_SECRET: secret,
      DEV_AI_PILOT_SIGNING_KEY: signing.key,
      DEV_AI_PILOT_SIGNING_KEY_ID: signing.id,
      DEV_AI_PILOT_VERIFICATION_KEYS: JSON.stringify([signing]),
      DEV_AI_PILOT_ENCRYPTION_ACTIVE_KEY_ID: encryption.id,
      DEV_AI_PILOT_ENCRYPTION_KEYS: JSON.stringify([encryption]),
      DEV_AI_PILOT_FINGERPRINT_ACTIVE_KEY_ID: fingerprint.id,
      DEV_AI_PILOT_FINGERPRINT_KEYS: JSON.stringify([fingerprint]),
      DEV_AI_PILOT_ADMISSION_HMAC_SECRET: admission.key,
      DEV_AI_PILOT_APP_DB_PASSWORD_URLENCODED: 'fixture-only',
      AI_DEV_OPENAI_API_KEY: 'fixture-only',
      DEV_AI_PILOT_POLICY: JSON.stringify({
        revision: 1,
        validFromMs: now - 1000,
        expiresAtMs: now + 60000,
        budgetMicros: 2176,
        principals: [{ tenantId: 'fixture-tenant', userId: 'fixture-user' }],
        entries: [{ entryId: 'getting-started', envelopeSha256: 'a'.repeat(64) }],
      }),
    };
    const gateway = pilotServiceEnv('pilot-gateway', supplied);
    const ai = pilotServiceEnv('pilot-ai', supplied);
    expect(devLivePilotEnabled(gateway)).toBe(true);
    expect(parseAiSigningConfig(gateway)).toMatchObject({ enabled: true, keyId: signing.id });
    expect(JSON.parse(ai.AI_REQUEST_VERIFICATION_KEYS)).toEqual([signing]);
    expect(parseRuntimeEnv(ai)).toMatchObject({
      AI_DEV_LIVE_PILOT_ENABLED: true,
      AI_INTERNAL_DEMO_ENABLED: false,
      AI_CONVERSATION_HTTP_ENABLED: true,
      AI_RESOURCE_SAFEGUARDS_ENABLED: true,
    });
    const legacy = JSON.parse(ai.AI_DEV_LIVE_PILOT_POLICY) as {
      revision: number;
      budgetMicros: number;
      principals: [{ tenantId: string; userId: string }];
      entries: unknown[];
    };
    const durable = {
      mode: 'persistent',
      revision: 2,
      budgetMicros: legacy.budgetMicros,
      principals: legacy.principals,
      entries: legacy.entries,
    };
    const { tenantId, userId } = legacy.principals[0];
    const parsed = parseRuntimeEnv({
      ...ai,
      AI_DEV_LIVE_PILOT_POLICY: JSON.stringify(durable),
    }).AI_DEV_LIVE_PILOT_POLICY;
    expect(isDevPilotPrincipal(parsed, tenantId, userId, now + 365 * 86_400_000)).toBe(true);
    expect(isDevPilotPrincipal(parsed, tenantId, 'another-user')).toBe(false);
    const parsePolicyBytes = (value: string, bytes: number) =>
      parseRuntimeEnv({ ...ai, AI_DEV_LIVE_PILOT_POLICY: value.padEnd(bytes) })
        .AI_DEV_LIVE_PILOT_POLICY;
    const persistentJson = JSON.stringify(durable);
    expect(parsePolicyBytes(persistentJson, 5120)?.mode).toBe('persistent');
    expect(() => parsePolicyBytes(persistentJson, 5121)).toThrow('AI_DEV_LIVE_PILOT_POLICY');
    expect(parsePolicyBytes(ai.AI_DEV_LIVE_PILOT_POLICY, 4096)?.revision).toBe(1);
    expect(() => parsePolicyBytes(ai.AI_DEV_LIVE_PILOT_POLICY, 4097)).toThrow(
      'AI_DEV_LIVE_PILOT_POLICY',
    );
    const parseBudget = (budgetMicros: number) =>
      parseRuntimeEnv({
        ...ai,
        AI_DEV_LIVE_PILOT_POLICY: JSON.stringify({ ...durable, budgetMicros }),
      }).AI_DEV_LIVE_PILOT_POLICY?.budgetMicros;
    const multiple = {
      ...durable,
      principals: [...durable.principals, { tenantId: 'another-tenant', userId }],
    };
    expect(() =>
      parseRuntimeEnv({ ...ai, AI_DEV_LIVE_PILOT_POLICY: JSON.stringify(multiple) }),
    ).toThrow('AI_DEV_LIVE_PILOT_POLICY');
    expect(
      parseRuntimeEnv({
        ...ai,
        AI_DEV_LIVE_PILOT_POLICY: JSON.stringify({ ...multiple, tenantBeta: true }),
      }).AI_DEV_LIVE_PILOT_POLICY?.tenantBeta,
    ).toBe(true);
    expect(parseBudget(100_000)).toBe(100_000);
    expect(() => parseBudget(100_001)).toThrow('AI_DEV_LIVE_PILOT_POLICY');
    expect(
      isDevPilotPrincipal(
        parseRuntimeEnv(ai).AI_DEV_LIVE_PILOT_POLICY,
        tenantId,
        userId,
        now + 60001,
      ),
    ).toBe(false);
    expect(() =>
      parseRuntimeEnv({
        ...ai,
        AI_DEV_LIVE_PILOT_POLICY: JSON.stringify({ ...durable, expiresAtMs: now + 60000 }),
      }),
    ).toThrow('AI_DEV_LIVE_PILOT_POLICY');
    expect(() => parseRuntimeEnv({ ...ai, AI_DEV_LIVE_PILOT_POLICY: '' })).toThrow(
      'AI_DEV_LIVE_PILOT_POLICY',
    );
    expect(() => parseRuntimeEnv({ ...ai, AI_DEV_OPENAI_API_KEY: '' })).toThrow(
      'AI_DEV_LIVE_PILOT_ENABLED/AI_DEV_OPENAI_API_KEY',
    );
    expect(() => parseRuntimeEnv({ ...ai, AI_DEV_OPENAI_PROJECT: 'fixture-project' })).toThrow(
      'AI_DEV_LIVE_PILOT_ENABLED/AI_DEV_OPENAI_PROJECT',
    );
    expect(() => parseRuntimeEnv({ ...ai, DEPLOY_ENV: 'prod' })).toThrow(
      'AI_DEV_LIVE_PILOT_ENABLED',
    );
    expect(parseRuntimeEnv({ ...ai, NODE_ENV: 'production' })).toMatchObject({
      DEPLOY_ENV: 'dev',
      AI_DEV_LIVE_PILOT_ENABLED: true,
    });
    expect(parseAiSigningConfig({ ...gateway, NODE_ENV: 'production' })).toMatchObject({
      enabled: true,
    });
    expect(() =>
      parseAiSigningConfig({ ...gateway, DEPLOY_ENV: 'prod', NODE_ENV: 'production' }),
    ).toThrow();
  });
});

describe('DEV eligibility-only deployment contract', () => {
  it('validates the exact generated startup configuration without DB, Redis or execution keys', () => {
    const env = deployedAiEnv();
    const config = parseRuntimeEnv(env);
    expect(config.NODE_ENV).toBe('production');
    expect(config.AI_AUTHENTICATED_ROUTES_ENABLED).toBe(true);
    expect(config.AI_SERVICE_PORT).toBe(4011);
    for (const [key, value] of Object.entries(config))
      if (key.endsWith('_ENABLED') && key !== 'AI_AUTHENTICATED_ROUTES_ENABLED')
        expect(value).toBe(false);
    for (const key of [
      'DATABASE_URL',
      'RABBITMQ_URL',
      'AI_ADMISSION_REDIS_URL',
      'AI_MESSAGE_ENCRYPTION_KEYS',
      'AI_FINGERPRINT_KEYS',
      'AI_REQUEST_VERIFICATION_KEYS',
    ])
      expect(env[key]).toBeUndefined();
  });
  it('never adds AI to migration/seed commands and uses the existing SHA-tagged image convention', () => {
    expect(script).not.toMatch(
      /docker_compose(?:_exec)?\s+(?:run\s+--rm\s+)?ai-service[^\n]*(?:prisma|migrate|seed|reconcile)/,
    );
    expect(script).toContain('is_sha_tagged_workphelo_ref "$AI_SERVICE_IMAGE"');
    expect(script).toContain('AI_SERVICE_URL=http://ai-service:4011');
    expect(script).toContain('ai_live="${AI_DEV_LIVE_PILOT_ENABLED:-false}"');
    expect(script).toContain('AI_REQUEST_SIGNING_ENABLED=${gateway_live}');
    const compose = readFileSync(join(root, 'infrastructure/docker-compose.dev.yml'), 'utf8');
    const ai = compose.split('\n  ai-service:\n')[1].split('\n  api-gateway:')[0];
    expect(ai).not.toContain('ports:');
    expect(ai).not.toContain('depends_on:');
    expect(ai).toContain('AI_SERVICE_IMAGE');
    expect(ai).toContain('/api/ready');
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    expect(workflow).toContain('steps.filter.outputs.ai-service');
    expect(workflow).toContain('dockerfile: apps/ai-service/Dockerfile');
    expect(workflow).toContain("- 'apps/ai-service/**'");
    const aiFilters = workflow
      .split('            ai-service:\n')[1]
      .split('            nextjs-web:')[0];
    expect(aiFilters).toContain("- 'infrastructure/docker-compose.dev.yml'");
    expect(aiFilters).not.toContain("- '.github/scripts/deploy-dev.sh'");
    expect(aiFilters).not.toContain("- '.github/workflows/deploy-dev.yml'");
  });
  it('scopes opt-in config to the existing services and keeps Redis admission private', () => {
    const compose = readFileSync(join(root, 'infrastructure/docker-compose.dev.yml'), 'utf8');
    const redis = compose.split('  ai-admission-redis:\n')[1].split('  ai-service:\n')[0];
    const gatewayValues = script.split('  ai_gateway_values=(\n')[1].split('\n  )')[0];
    const aiValues = script.split('  ai_service_values=(\n')[1].split('\n  )')[0];
    expect(redis).toContain('profiles: [ai-live]');
    expect(redis).toContain('networks: [ai-admission]');
    expect(redis).toMatch(/--maxmemory-policy,\s+noeviction,/);
    expect(redis).not.toContain('ports:');
    expect(gatewayValues).toContain('AI_ADMISSION_REDIS_URL');
    expect(gatewayValues).not.toMatch(
      /AI_DEV_OPENAI_API_KEY|DATABASE_URL|AI_MESSAGE_ENCRYPTION_KEYS/,
    );
    expect(aiValues).toContain('AI_DEV_OPENAI_API_KEY');
    expect(aiValues).not.toMatch(/AI_ADMISSION_REDIS_URL|AI_REQUEST_SIGNING_KEY/);
    expect(script).toContain('docker_compose config --quiet');
  });

  it('binds the AI preflight to the real shared DEV database and preserves read-only verification', () => {
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    const preflight = readFileSync(
      join(root, 'apps/ai-service/src/config/dev-shared-database-preflight.ts'),
      'utf8',
    );
    expect(workflow).toContain('node .github/scripts/dev-ai-shared-database-target.cjs');
    expect(script).not.toContain('workphelo_ai_dev_pilot');
    expect(script).toContain(
      'verifyDevSharedDatabase(process.env.DATABASE_URL,process.env.DEV_AI_SHARED_DB_TARGET_SHA256,',
    );
    expect(preflight).toContain('SET TRANSACTION READ ONLY');
    expect(preflight).toContain('pg_auth_members');
    expect(preflight).toContain("'DELETE,TRUNCATE,TRIGGER'");
  });

  it('binds restricted pooler logins to the authoritative DEV project without copying credentials', () => {
    const { databaseTarget, bindAiConnection } = loadGateway(
      join(root, '.github/scripts/dev-ai-shared-database-target.cjs'),
    ) as {
      databaseTarget: (url: string) => string;
      bindAiConnection: (reference: string, url: string, role: string) => string;
    };
    const project = 'a'.repeat(20);
    const host = 'aws-fixture.pooler.supabase.com:5432/postgres';
    const reference = `postgresql://postgres.${project}:erp-fixture@${host}?sslmode=require`;
    const runtime = `postgresql://pilot_app:ai-fixture@${host}?schema=ai&sslmode=require`;
    const bind = (value: string) => bindAiConnection(reference, value, 'pilot_app');
    const routed = bind(runtime);
    expect(new URL(routed).username).toBe(`pilot_app.${project}`);
    expect(new URL(routed).password).toBe('ai-fixture');
    expect(databaseTarget(routed)).toBe(databaseTarget(reference));
    expect(bind(routed)).toBe(routed);
    expect(() => databaseTarget(runtime)).toThrow();
    expect(() => bind(runtime.replace('pilot_app:', `pilot_app.${'b'.repeat(20)}:`))).toThrow();
    expect(() => bind(runtime.replace('5432', '6543'))).toThrow();
    expect(() => bind(runtime.replace('sslmode=require', 'sslmode=disable'))).toThrow();
    expect(() => bind(runtime.replace('ai-fixture', 'erp-fixture'))).toThrow();

    const migrator = bindAiConnection(
      reference,
      runtime.replace('pilot_app:ai-fixture', 'ai_dev_migrator:migrator-fixture'),
      'ai_dev_migrator',
    );
    expect(new URL(migrator).username).toBe(`ai_dev_migrator.${project}`);
    expect(databaseTarget(migrator)).toBe(databaseTarget(reference));
    const directReference = 'postgresql://postgres:erp-fixture@localhost:5432/postgres';
    const directRuntime = 'postgresql://pilot_app:ai-fixture@localhost:5432/postgres?schema=ai';
    expect(bindAiConnection(directReference, directRuntime, 'pilot_app')).toBe(directRuntime);
  });

  it('runs the shared database bootstrap only by explicit DEV invocation with separate roles', () => {
    const workflow = readFileSync(
      join(root, '.github/workflows/dev-ai-database-bootstrap.yml'),
      'utf8',
    );
    const host = readFileSync(join(root, '.github/scripts/dev-ai-database-bootstrap.sh'), 'utf8');
    const migrator = readFileSync(join(root, '.github/scripts/dev-ai-db-migrator.cjs'), 'utf8');
    expect(workflow).toContain("github.ref == 'refs/heads/dev'");
    expect(workflow).toContain(
      "github.event_name == 'workflow_dispatch' || github.run_attempt > 1",
    );
    expect(workflow).toContain('"$BOOTSTRAP" != true || "$LIVE" != false');
    expect(workflow).toContain('secrets.DEV_AI_MIGRATION_DATABASE_URL');
    expect(workflow).toContain('secrets.DEV_AI_DATABASE_URL');
    expect(workflow).toContain('StrictHostKeyChecking=yes');
    const hostWorkflow = workflow.split('      - name: Validate the staged OpenAI key')[0];
    expect(hostWorkflow).not.toContain('AI_DEV_OPENAI_API_KEY');
    expect(workflow).toContain('[[ "$BOOTSTRAP" == false && "$LIVE" == false ]]');
    expect(workflow).toContain('touch "$directory/bundle/inspect-only"');
    expect(host).toContain('AI database inspection only; no migration or grant command executed.');
    expect(workflow).toContain('find "$bundle/assets" -type d -exec chmod 0555 {} +');
    expect(workflow).toContain('find "$bundle/assets" -type f -exec chmod 0444 {} +');
    expect(host).toContain('source=$bundle/assets,target=/reviewed,readonly');
    expect(host).toContain('--env-file "$bundle/$flavor.env"');
    expect(host).toContain('safeCodes.has(value)');
    expect(host).not.toContain('error.message');
    expect(host).not.toContain('error.stack');
    expect(host).toContain('migrate status');
    expect(host).not.toContain('migrate reset');
    expect(migrator).toContain("identity.role !== 'ai_dev_migrator'");
    expect(migrator).toContain('SET TRANSACTION READ ONLY');
  });

  it('allows the staged migrator to verify exactly five migrations without enabling bootstrap', () => {
    const workflow = readFileSync(
      join(root, '.github/workflows/dev-ai-database-bootstrap.yml'),
      'utf8',
    );
    const host = readFileSync(join(root, '.github/scripts/dev-ai-database-bootstrap.sh'), 'utf8');
    const migrator = readFileSync(join(root, '.github/scripts/dev-ai-db-migrator.cjs'), 'utf8');
    expect(workflow).toContain(
      'if [[ "$MODE" == check ]]; then touch "$directory/bundle/check-only"; fi',
    );
    expect(workflow).toContain('Migration URL requires exactly one schema=ai.');
    const preflight = host
      .split('# The check is strictly read-only')[1]
      .split('# The runtime fixture')[0];
    expect(preflight).toContain('dev-ai-db-migrator.cjs preflight');
    expect(preflight).toContain('exit');
    expect(preflight).not.toMatch(/migrate deploy|retire-migrator|migrator.cjs grant/);
    expect(migrator).toContain("action === 'preflight' && applied !== 5");
    expect(host).toContain('process.argv[2] === "true" ? true : undefined');
  });

  it('requires a plausible staged DEV key without any comparison reference', () => {
    const { providerKeyStatus } = loadGateway(
      join(root, '.github/scripts/dev-ai-check-provider-key.cjs'),
    ) as { providerKeyStatus: (key?: string) => string };
    expect(providerKeyStatus('sk-proj-fixture-only')).toBe('accepted');
    expect(providerKeyStatus(undefined)).toBe('missing');
    expect(providerKeyStatus('sk-')).toBe('invalid-prefix');
    expect(providerKeyStatus('a'.repeat(64))).toBe('invalid-prefix');
    expect(providerKeyStatus('Bearer sk-fixture')).toBe('contains-space-or-non-printable-ascii');
    expect(providerKeyStatus('sk-fixture\n')).toBe('contains-space-or-non-printable-ascii');
    expect(providerKeyStatus('sk-fixturé')).toBe('contains-space-or-non-printable-ascii');
    expect(providerKeyStatus('sk-' + 'x'.repeat(510))).toBe('length-out-of-range');
    const workflow = readFileSync(
      join(root, '.github/workflows/dev-ai-database-bootstrap.yml'),
      'utf8',
    );
    expect(workflow).not.toContain('AI_DEV_OPENAI_KEY_SHA256');
  });

  it('retires only the AI migrator after verifying migrations and the runtime ledger', () => {
    const workflow = readFileSync(
      join(root, '.github/workflows/dev-ai-database-bootstrap.yml'),
      'utf8',
    );
    const host = readFileSync(join(root, '.github/scripts/dev-ai-database-bootstrap.sh'), 'utf8');
    const retire = readFileSync(join(root, '.github/scripts/dev-ai-retire-migrator.cjs'), 'utf8');
    expect(workflow).toContain('if [[ "$MODE" == retire ]]; then');
    expect(workflow).toContain('> "$directory/bundle/retirement.env"');
    expect(host.indexOf('dev-ai-db-migrator.cjs verify')).toBeLessThan(
      host.indexOf('Hosted AI ledger verified'),
    );
    expect(host.indexOf('Hosted AI ledger verified')).toBeLessThan(
      host.indexOf('dev-ai-retire-migrator.cjs'),
    );
    expect(retire).toContain('ALTER ROLE ai_dev_migrator NOLOGIN PASSWORD NULL');
    expect(retire).toContain('FROM ai_dev_migrator');
    expect(retire).not.toMatch(/DROP ROLE|TRUNCATE|DELETE FROM/);
  });

  it('initializes only absent shared DEV AI roles and transfers credentials encrypted', () => {
    const workflow = readFileSync(
      join(root, '.github/workflows/dev-ai-initialize-roles.yml'),
      'utf8',
    );
    const initializer = readFileSync(
      join(root, '.github/scripts/dev-ai-initialize-roles.cjs'),
      'utf8',
    );
    const exporter = readFileSync(
      join(root, '.github/scripts/dev-ai-role-credential-export.cjs'),
      'utf8',
    );
    expect(workflow).toContain("github.ref == 'refs/heads/dev'");
    expect(workflow).toContain('"$ENABLED" == true && "$LIVE" == false');
    expect(workflow).toContain('encrypted-dev-ai-role-credentials');
    expect(workflow).toContain('chmod 0444 "$directory/initializer.cjs"');
    expect(workflow).toContain('--env-file "$directory/initializer.env"');
    expect(workflow).toContain(
      'source=$directory/initializer.cjs,target=/reviewed-initializer.cjs,readonly',
    );
    expect(workflow.indexOf('actions/upload-artifact@v4')).toBeLessThan(
      workflow.indexOf('Create the two restricted roles'),
    );
    expect(workflow).not.toContain('AI_DEV_OPENAI_API_KEY');
    expect(initializer).toContain('state.roles_exist');
    expect(initializer).toContain('state.schema_exists');
    expect(initializer).toContain('SCRAM-SHA-256');
    expect(exporter).toContain('aes-256-gcm');
    expect(exporter).toContain('rsa');
  });

  it('runs the incident audit read-only and emits only projected metadata', () => {
    const workflow = readFileSync(join(root, '.github/workflows/dev-ai-bootstrap.yml'), 'utf8');
    const script = readFileSync(join(root, '.github/scripts/dev-ai-attempt-audit.sh'), 'utf8');
    expect(workflow).toContain("vars.DEV_AI_INVENTORY_MODE == 'attempt-audit'");
    expect(workflow).toContain('if [[ "$ATTEMPT_AUDIT" == true ]]; then');
    expect(script).not.toContain('api.openai.com');
    const body = script.split("<<'AUDIT'\n")[1].split('\nAUDIT')[0];
    const fixture = `
      const originalRequire = require;
      const assert = originalRequire('node:assert/strict');
      const forbidden = 'PRIVATE_PAYLOAD_CANARY';
      const stamp = new Date('2026-12-11T11:00:00Z');
      const tx = {
        readOnly: false,
        async $executeRaw(strings) {
          assert.equal(strings.join(''), 'SET TRANSACTION READ ONLY');
          this.readOnly = true;
        },
        async $queryRaw(strings) {
          assert.equal(this.readOnly, true);
          const sql = strings.join('?');
          assert.doesNotMatch(sql, /SELECT\\s+\\*/i);
          if (process.env.FAIL_PROBE === 'yes') throw new Error(forbidden);
          if (sql.includes('current_user')) return [{restricted:true, readOnly:true}];
          if (sql.includes('AiConversationMessage')) return [{
            role:'ASSISTANT', status:'STORED', sequence:2, createdAt:stamp,
            encryptedPayloadPresent:true, ciphertext:forbidden, content:forbidden, keyId:forbidden,
          }];
          assert.match(sql, /AiDevPilotAttempt/);
          return [{
            policyRevision:1, claimedAt:stamp, inFlightUntil:stamp, costMicros:2176,
            completedAtPresent:true, providerRequestIdPresent:true, providerResponseIdPresent:true,
            inputTokensPresent:true, outputTokensPresent:true, operationId:forbidden,
            providerRequestId:forbidden, providerResponseId:forbidden,
          }];
        }
      };
      require = (name) => {
        assert.equal(name, './prisma/generated/client');
        return {PrismaClient: class {
          $transaction(callback) { return callback(tx); }
          async $disconnect() {}
        }};
      };
    `;
    for (const fail of ['no', 'yes']) {
      const run = spawnSync(process.execPath, ['-e', fixture + body], {
        encoding: 'utf8',
        env: {
          DEPLOY_ENV: 'dev',
          DATABASE_URL:
            'postgresql://pilot_app.abcdefghijklmnopqrst:PRIVATE_CREDENTIAL@fixture.pooler.supabase.com/db?schema=ai',
          FAIL_PROBE: fail,
        },
      });
      expect(run.stdout + run.stderr).not.toMatch(/PRIVATE_|operationId|ciphertext|keyId/i);
      if (fail === 'yes') {
        expect(run.status).toBe(1);
        expect(run.stdout).toBe('');
        expect(run.stderr.trim()).toBe('DEV AI attempt audit unavailable.');
      } else {
        expect(run.status).toBe(0);
        expect(run.stderr).toBe('');
        const result = JSON.parse(run.stdout.slice('dev_ai_attempt_audit='.length)) as {
          messages: unknown[];
          attempt: Record<string, unknown>;
        };
        expect(result.messages).toEqual([
          {
            role: 'ASSISTANT',
            status: 'STORED',
            sequence: 2,
            createdAt: '2026-12-11T11:00:00.000Z',
            encryptedPayloadPresent: true,
          },
        ]);
        expect(Object.keys(result.attempt)).toEqual([
          'policyRevision',
          'claimedAt',
          'inFlightUntil',
          'costMicros',
          'completedAtPresent',
          'providerRequestIdPresent',
          'providerResponseIdPresent',
          'inputTokensPresent',
          'outputTokensPresent',
        ]);
      }
    }
  });

  it('reconciles the receipt and stored pair without exposing protected fields', () => {
    const script = readFileSync(join(root, '.github/scripts/dev-ai-reconcile-attempt.sh'), 'utf8');
    const body = script.split("<<'AUDIT'\n")[1].split('\nAUDIT')[0];
    expect(script).not.toContain('api.openai.com');
    const fixture = `
      const assert = require('node:assert/strict');
      const mockHash = require('node:crypto').createHash;
      const secret = 'PRIVATE_IDEMPOTENCY';
      const at = new Date('2026-12-11T13:25:00Z');
      const scope = (tenant, owner, key) => JSON.stringify(['ai.append.v1', tenant, owner, key]);
      let readOnly = false;
      let query = 0;
      const tx = {
        async $executeRaw(strings) {
          assert.equal(strings.join(''), 'SET TRANSACTION READ ONLY');
          readOnly = true;
        },
        async $queryRaw(strings) {
          assert.equal(readOnly, true);
          query++;
          if (query === 1) return [{ restricted: true, readOnly: true }];
          if (query === 2) return [
            { policyRevision: 1, costMicros: 2176, completedAt: null },
            {
              policyRevision: 3, costMicros: 2176, claimedAt: at, completedAt: at,
              operationId: mockHash('sha256').update(scope(
                '9db48b60-2903-4475-ae2e-96f0ea378ac5',
                '01040417-9ce6-4d12-ba63-174f4c05c8ac',
                process.env.FIXTURE_MISMATCH === 'true' ? 'different' : secret
              )).digest('hex'),
              providerRequestId: 'req_auditfixture', providerResponseId: 'resp_auditfixture',
              inputTokens: 143, outputTokens: 61,
            },
          ];
          if (query === 3) return [{
            idempotencyKey: secret, resultConversationId: '11111111-1111-4111-8111-111111111111',
            resultMessageId: '22222222-2222-4222-8222-222222222222',
          }];
          assert.match(strings.join(''), /AiConversationMessage/);
          return [
            { role: 'USER', status: 'STORED', encrypted: true, content: 'PRIVATE_PROMPT' },
            { role: 'ASSISTANT', status: 'STORED', encrypted: true, ciphertext: 'PRIVATE_CIPHERTEXT' },
          ];
        },
      };
      const originalRequire = require;
      require = (name) => {
        if (name === './dist/persistence/retention-policy') return { appendReceiptLockScope: scope };
        if (name === './prisma/generated/client') return { PrismaClient: class {
          $transaction(callback) { return callback(tx); }
          async $disconnect() {}
        }};
        return originalRequire(name);
      };
    `;
    for (const mismatch of ['false', 'true']) {
      const run = spawnSync(process.execPath, ['-e', fixture + body], {
        encoding: 'utf8',
        env: {
          DEPLOY_ENV: 'dev',
          DATABASE_URL:
            'postgresql://pilot_app.abcdefghijklmnopqrst:PRIVATE_CREDENTIAL@fixture.pooler.supabase.com/db?schema=ai',
          FIXTURE_MISMATCH: mismatch,
        },
      });
      expect(run.stdout + run.stderr).not.toContain('PRIVATE_');
      if (mismatch === 'true') {
        expect(run.status).toBe(1);
        expect(run.stdout).toBe('');
      } else {
        expect(run.status).toBe(0);
        const summary: unknown = JSON.parse(
          run.stdout.slice('dev_ai_provider_reconciliation='.length),
        );
        expect(summary).toMatchObject({
          storedEncryptedPair: true,
          originalHeldMicros: 2176,
          successfulHeldMicros: 2176,
          messageRoles: ['USER', 'ASSISTANT'],
          providerRequestId: 'req_auditfixture',
          providerResponseId: 'resp_auditfixture',
          inputTokens: 143,
          outputTokens: 61,
        });
      }
    }
  });

  it('filters incident logs to allowlisted stages and detail timing fields', () => {
    const script = readFileSync(join(root, '.github/scripts/dev-ai-attempt-audit.sh'), 'utf8');
    const filter = script.split("node -e '\n")[1].split("\n  '")[0];
    const fixture = [
      {
        stage: 'provider_headers_received',
        traceId: '72289c75-959c-43ea-992a-d5aa52bb250a',
        elapsedMs: 320,
        status: 200,
        content: 'PRIVATE_MESSAGE',
        providerRequestId: 'PRIVATE_RECEIPT',
      },
      {
        route: '/api/conversations/:conversationId',
        method: 'GET',
        status: 504,
        durationMs: 4700,
        requestId: 'PRIVATE_ID',
      },
      { stage: 'PRIVATE_STAGE', elapsedMs: 500, message: 'PRIVATE_DRIVER_ERROR' },
    ];
    const run = spawnSync(process.execPath, ['-e', filter], {
      encoding: 'utf8',
      input: fixture.map((line) => '2026-12-11T11:00:00Z ' + JSON.stringify(line)).join('\n'),
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toBe('');
    expect(run.stdout.trim().split('\n')).toEqual([
      'dev_ai_attempt_stage={"at":"2026-12-11T11:00:00.000Z","stage":"provider_headers_received","elapsedMs":320,"status":200}',
      'dev_ai_detail_timing={"at":"2026-12-11T11:00:00.000Z","status":504,"durationMs":4700}',
    ]);
  });

  it('gates hosted DEV AI startup on its namespace firewall and keeps stop independent of deploy', () => {
    const workflow = readFileSync(join(root, '.github/workflows/dev-ai-egress.yml'), 'utf8');
    const guard = readFileSync(join(root, '.github/scripts/dev-ai-egress-control.sh'), 'utf8');
    expect(workflow).toContain('group: dev-ai-provider-egress');
    expect(workflow).not.toContain('AI_DEV_OPENAI_API_KEY');
    expect(workflow).toContain('StrictHostKeyChecking=yes');
    expect(script).toContain('dev-ai-egress-control.sh" require-armed');
    expect(script).toContain('dev-ai-egress-control.sh" apply');
    expect(guard).toContain('policy drop');
    expect(guard).toContain('nsenter --net=');
    expect(guard).toContain('ip daddr @provider_v4 tcp dport 443 accept');
    expect(guard).toContain('ip daddr @database_v4 tcp dport 5432 accept');
    expect(guard).toContain('write_status stopped ready');
    expect(guard).toContain('docker stop --time 0');
  });

  it.each([
    ['', 'set database_v4 { type ipv4_addr;  }'],
    [
      '192.0.2.10,192.0.2.11',
      'set database_v4 { type ipv4_addr; elements = { 192.0.2.10,192.0.2.11 }; }',
    ],
  ])('renders the DEV firewall with PostgreSQL addresses %j', (database, expected) => {
    const guard = join(root, '.github/scripts/dev-ai-egress-control.sh');
    const rules = execFileSync('bash', [guard, 'render-rules', '198.51.100.10', database], {
      encoding: 'utf8',
    });
    expect(rules).toContain(expected);
    expect(rules).not.toContain('\\');
    expect(rules).toContain('set provider_v4 { type ipv4_addr; elements = { 198.51.100.10 }; }');
    expect(rules).toContain('policy drop;');
    expect(rules.match(/^ +.* accept$/gm)?.map((line) => line.trim())).toEqual([
      'oifname "lo" accept',
      'ct direction reply accept',
      'ip daddr @database_v4 tcp dport 5432 accept',
      'ip daddr @provider_v4 tcp dport 443 accept',
    ]);
    expect(rules).toContain('meta l4proto tcp reject with tcp reset');
  });

  it('requires a higher host revision for policy changes and refuses older or corrupt state', () => {
    const guard = join(root, '.github/scripts/dev-ai-egress-control.sh');
    const first = 'a'.repeat(64);
    const changed = 'b'.repeat(64);
    const check = (...args: string[]) =>
      spawnSync('bash', [guard, 'check-policy-revision', ...args]).status;
    expect(check('1', first)).toBe(1);
    expect(check('2', first)).toBe(0);
    expect(check('2', first, '2', first)).toBe(0);
    expect(check('2', changed, '2', first)).toBe(1);
    expect(check('2', first, '3', changed)).toBe(1);
    expect(check('3', changed, '2', first)).toBe(0);
    expect(check('3', changed, '03', first)).toBe(1);
  });

  it('uses only the current namespace marker and fails closed after stop or recreation', async () => {
    const env = jest.replaceProperty(process, 'env', {
      DEPLOY_ENV: 'dev',
      AI_DEV_LIVE_PILOT_ENABLED: 'true',
      AI_DEV_EGRESS_GATE_PATH: '/run/workphelo-ai-egress/ready',
      AI_DEV_LIVE_PILOT_POLICY: '{"mode":"persistent","revision":2}',
    });
    const namespace = jest.spyOn(fs, 'readlink').mockResolvedValue('net:[42]');
    const pin = createHash('sha256').update(process.env.AI_DEV_LIVE_PILOT_POLICY!).digest('hex');
    const marker = jest
      .spyOn(fs, 'readFile')
      .mockImplementation((path) =>
        Promise.resolve(path === '/run/workphelo-ai-egress/policy' ? `2 ${pin}\n` : 'net:[42]\n'),
      );
    try {
      await expect(checkDevEgress()).resolves.toBe(true);
      const policy = process.env.AI_DEV_LIVE_PILOT_POLICY;
      process.env.AI_DEV_LIVE_PILOT_POLICY = '{"mode":"persistent","revision":1}';
      await expect(checkDevEgress()).resolves.toBe(false);
      process.env.AI_DEV_LIVE_PILOT_POLICY = policy;
      marker.mockResolvedValueOnce('stopped\n');
      await expect(checkDevEgress()).resolves.toBe(false);
      namespace.mockResolvedValueOnce('net:[43]');
      await expect(checkDevEgress()).resolves.toBe(false);
      marker.mockRejectedValueOnce(new Error('not ready'));
      await expect(checkDevEgress()).resolves.toBe(false);
      process.env.DEPLOY_ENV = 'prod';
      await expect(checkDevEgress()).resolves.toBe(false);
    } finally {
      marker.mockRestore();
      namespace.mockRestore();
      env.restore();
    }
  });

  it('scopes guarded DEV AI replacements and preserves disarmed AI on ordinary deployments', () => {
    const gate = script.split('requested_ai_live=')[1].split('API_GATEWAY_IMAGE=')[0];
    const rollout = script
      .split('section "Deploy"\n')[1]
      .split('log "✓ Compose rollout finished"')[0];
    const run = (
      changed: string,
      armed = false,
      explicit = false,
      recovery = true,
      maintenance = false,
      requestedLive = true,
    ) =>
      execFileSync(
        'bash',
        [
          '-ec',
          [
            'die() { printf "%s\\n" "$*"; exit 0; }',
            'log() { printf "%s\\n" "$*"; }',
            String.raw`service_changed() { [[ "$CHANGED_SERVICES" == *\""$1"\"* ]]; }`,
            'read_env_value() { printf true; }',
            'bash() { printf "%s\\n" "$2"; [[ "$2" == stop || "$ARMED" == true ]]; }',
            'docker_compose_exec() { printf "verified %s\\n" "$1"; }',
            'docker_compose() { if [[ "$1" == ps ]]; then printf preserved; else printf "%s\\n" "$*"; fi; }',
            'wait_for_container_health() { printf "healthy %s\\n" "$1"; }',
            'requested_ai_live=' + gate,
            rollout,
          ].join('\n'),
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            AI_DEV_LIVE_PILOT_ENABLED: String(requestedLive),
            DEV_AI_MAINTENANCE_OFF: String(maintenance),
            DEV_AI_EXPLICIT_ROLLOUT: String(explicit),
            DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS: String(recovery),
            CHANGED_SERVICES: changed,
            COMPOSE_ENV_FILE: join(root, 'package.json'),
            DEPLOY_PATH: 'fixture',
            BUILD_SHA: 'a'.repeat(40),
            ARMED: String(armed),
          },
        },
      );
    for (const [changed, target] of [
      ['["nextjs-web"]', 'nextjs'],
      ['["hr-service"]', 'hr-service'],
      ['["api-gateway","auth-service"]', 'api-gateway auth-service'],
    ]) {
      const output = run(changed);
      expect(output).toContain('up -d --no-deps --no-build ' + target);
      expect(output).toContain('DEV AI container preserved without egress arming');
      expect(output).not.toContain('require-armed');
    }
    expect(run('["ai-service"]')).toContain('DEV AI image deferred');
    expect(run('["ai-service","hr-service"]', true)).not.toContain('require-armed');
    const off = run('["ai-service","api-gateway"]', false, false, true, true, false);
    expect(off).toContain('stop\nup -d --no-deps --no-build ai-service api-gateway');
    expect(off).toContain('verified ai-service');
    expect(off).toContain('verified api-gateway');
    expect(off).not.toMatch(/require-armed|apply/);
    expect(run('["ai-service","api-gateway"]', false, false, true, true)).toContain(
      'DEV AI maintenance requires inference off',
    );
    expect(
      run('["ai-service","api-gateway","nextjs-web"]', false, false, true, true, false),
    ).not.toContain('up -d');
    const live = run('["ai-service","api-gateway"]', true, true);
    expect(live).toContain('require-armed');
    expect(live).toContain('up -d --no-deps --no-build ai-service\napply');
    expect(live).toContain('up -d --no-deps --no-build api-gateway');
    const denied = run('["ai-service","api-gateway"]', false, true);
    expect(denied).toContain('Explicit DEV AI rollout requires verified egress');
    expect(denied).not.toContain('up -d');
    expect(run('["ai-service"]', true, false, false)).toContain(
      'DEV AI live rollout requires ERP migration and seed recovery mode',
    );
  });

  it('uses only the verified running image for guarded ERP status checks', () => {
    const helper = script
      .split('running_guarded_image() {')[1]
      .split('\nif [[ "$ai_live" == true ]]; then')[0];
    const run = (fixture: Record<string, string> = {}) =>
      spawnSync(
        'bash',
        [
          '-c',
          [
            'docker_compose() { printf "%s" "aaaaaaaaaaaa"; }',
            `docker() {
          if [[ "$1" == inspect ]]; then
            printf '%s %s %s' "$HEALTH" "$RUNNING_REF" "$RUNNING_DIGEST"
          else
            printf '%s' "$LOCAL_DIGEST"
          fi
        }`,
            'is_sha_tagged_workphelo_ref() { [[ "${1##*:}" =~ ^[a-f0-9]{40}$ ]]; }',
            'running_guarded_image() {' + helper,
            'running_guarded_image auth-service auth-service',
          ].join('\n'),
        ],
        {
          env: {
            IMAGE_PREFIX: 'ghcr.io/example/workphelo',
            HEALTH: 'healthy',
            RUNNING_REF: 'ghcr.io/example/workphelo/auth-service:' + 'a'.repeat(40),
            RUNNING_DIGEST: 'sha256:' + 'b'.repeat(64),
            LOCAL_DIGEST: 'sha256:' + 'b'.repeat(64),
            ...fixture,
          },
          encoding: 'utf8',
        },
      );
    expect(run().stdout.trim()).toBe('ghcr.io/example/workphelo/auth-service:' + 'a'.repeat(40));
    expect(run({ HEALTH: 'unhealthy' }).status).toBe(1);
    expect(
      run({ RUNNING_REF: 'ghcr.io/example/workphelo/hr-service:' + 'a'.repeat(40) }).status,
    ).toBe(1);
    expect(run({ LOCAL_DIGEST: 'sha256:' + 'c'.repeat(64) }).status).toBe(1);
  });

  it('classifies rejected live deployment preflights without logging input values', () => {
    const preflight = script
      .split('node -e \'\n    let check = "runtime modules";')[2]
      .split("\n    }' || die")[0];
    const program = `
      class RuntimeConfigurationError extends Error {}
      function run(require) {
        let check = "runtime modules";${preflight}
      }
      }
      run(() => ({
        RuntimeConfigurationError,
        parseRuntimeEnv() {
          throw new RuntimeConfigurationError(process.argv[1]);
        },
      }));
    `;
    const fail = (message: string) => {
      const result = spawnSync(process.execPath, ['-e', program, message], {
        encoding: 'utf8',
        env: { AI_DEV_OPENAI_API_KEY: 'sensitive-fixture-value' },
      });
      expect(result.status).toBe(1);
      return result.stderr.trim();
    };
    expect(fail('Invalid or missing AI runtime configuration: AI_REQUEST_VERIFICATION_KEYS')).toBe(
      'DEV AI preflight failed: runtime configuration (AI_REQUEST_VERIFICATION_KEYS)',
    );
    expect(fail('sensitive-fixture-value')).toBe('DEV AI preflight failed: runtime configuration');
  });

  it('summarizes only the running legacy DEV policy and never reports raw principals or pins', () => {
    const inventory = readFileSync(
      join(root, '.github/scripts/dev-ai-bootstrap-inventory.sh'),
      'utf8',
    );
    const summary = inventory
      .split("  report('dev_live_enabled', process.env.AI_DEV_LIVE_PILOT_ENABLED === 'true');")[1]
      .split('  if (!aiTarget())')[0];
    const check = (env: Record<string, string>) =>
      execFileSync(
        process.execPath,
        [
          '-e',
          `
          const originalRequire = require;
          const pin = 'a'.repeat(64);
          const modules = {
            './dist/config/runtime-env': { parseRuntimeEnv: () => ({ AI_DEV_LIVE_PILOT_POLICY: {
              mode: 'persistent', revision: 5, budgetMicros: 100000,
              principals: [{tenantId: 'private-tenant', userId: 'private-user'}],
              entries: [{entryId: 'getting-started', envelopeSha256: process.env.PIN || pin}],
            } }) },
            './dist/inference/dev-live-guidance': { listDevLiveGuidance: () => [
              {binding:{entryId: 'getting-started'}, envelopeSha256: pin},
            ] },
            './dist/config/dev-egress-gate': { checkDevEgress: async () => !process.env.STOPPED },
          };
          const safeRequire = (name) => modules[name] || originalRequire(name);
          const report = (_label, value) => console.log(value);
          (async (require) => { ${summary} })(safeRequire);
          `,
        ],
        { env, encoding: 'utf8' },
      ).trim();
    const allowed = check({});
    expect(JSON.parse(allowed)).toEqual({
      revision: 5,
      budgetMicros: 100000,
      principalHash: createHash('sha256')
        .update(JSON.stringify(['private-tenant', 'private-user']))
        .digest('hex'),
      entries: ['getting-started'],
    });
    expect(allowed).not.toContain('private-');
    expect(allowed).not.toContain('a'.repeat(64));
    expect(check({ STOPPED: 'true' })).toBe('');
    expect(check({ PIN: 'private-value' })).toBe('');
  });

  it('creates a passive egress run for catalog-only commits on dev', () => {
    const workflow = readFileSync(join(root, '.github/workflows/dev-ai-egress.yml'), 'utf8');
    expect(workflow).toContain('      - apps/ai-service/src/inference/dev-contextual-guidance.ts');
    expect(workflow).toContain("github.event_name == 'push' && github.run_attempt == 1");
    expect(workflow).toContain(
      "github.event_name == 'workflow_dispatch' || github.run_attempt > 1",
    );
  });

  it('preflights all compiled DEV content pins and refuses an altered digest', () => {
    const binding = script.split('check = "approved envelope binding";')[1].split('} else if')[0];
    const program = `
      const { approved, entries } = JSON.parse(process.argv[1]);
      const listDevLiveGuidance = () => approved;
      const policy = { entries };
      try { ${binding} } catch { process.exitCode = 1; }
    `;
    const approved = listDevLiveGuidance();
    const entries = approved.map(({ binding, envelopeSha256 }) => ({
      entryId: binding.entryId,
      envelopeSha256,
    }));
    expect(entries).toHaveLength(37);
    const policy = {
      mode: 'persistent',
      revision: 9,
      budgetMicros: 100000,
      principals: [{ tenantId: 'a'.repeat(36), userId: 'b'.repeat(36) }],
      entries,
    };
    expect(Buffer.byteLength(JSON.stringify(policy))).toBeLessThanOrEqual(5120);
    expect(
      spawnSync(process.execPath, ['-e', program, JSON.stringify({ approved, entries })]).status,
    ).toBe(0);
    entries[2] = { ...entries[2], envelopeSha256: 'a'.repeat(64) };
    expect(
      spawnSync(process.execPath, ['-e', program, JSON.stringify({ approved, entries })]).status,
    ).toBe(1);
  });

  describe('reviewed DEV web rollout', () => {
    const host = readFileSync(join(root, '.github/scripts/deploy-dev-reviewed-web.sh'), 'utf8');
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    const webJob = workflow.split('\n  reviewed-web:')[1];
    const prior = 'ghcr.io/datrix-tech-solutions/work-phelo/nextjs-web:' + 'a'.repeat(40);
    const staged =
      'ghcr.io/datrix-tech-solutions/work-phelo/nextjs-web@sha256:' +
      'febac98a8b24f85a8f0afcf5809ab5ddcebe418c145b180cb47990fa5bf86b24';

    function run(scenario: string, recovery = 'true') {
      const fixture = mkdtempSync(join(tmpdir(), 'dev-web-rollout-'));
      const envFile = join(fixture, '.compose.dev.env');
      const original = 'DEPLOY_ENV=dev\nNEXTJS_IMAGE=' + prior + '\nAUTH_IMAGE=preserve\n';
      writeFileSync(envFile, original);
      writeFileSync(join(fixture, 'active'), prior + '\n');
      mkdirSync(join(fixture, 'infrastructure'));
      writeFileSync(join(fixture, 'infrastructure/docker-compose.dev.yml'), 'fixture');
      const mocks = `
        flock() { [[ "$SCENARIO" != locked ]]; }
        sha256sum() {
          if [[ "$SCENARIO" == drift ]]; then printf 'drift -\n';
          else printf 'ff7e47f76edcfafdbb484cf90e92791838eed4d6abb50636b8a94646818c3b99 -\n'; fi
        }
        curl() {
          if [[ "\${*: -1}" == */health ]]; then return 0; fi
          printf 'That follow-up needs its own topic.\n'
        }
        docker() {
          case "$1:\${2:-}" in
            image:inspect)
              [[ "$SCENARIO" != missing || "$5" != "$CANDIDATE" ]] || return 1
              printf 'sha256:%064d\n' 0
              ;;
            compose:--project-name)
              local file="$5"
              shift 7
              if [[ "$*" == 'ps -q nextjs' ]]; then
                printf 'aaaaaaaaaaaa\n'
              elif [[ "$*" == 'up -d --no-deps --no-build --pull never nextjs' ]]; then
                sed -n 's/^NEXTJS_IMAGE=//p' "$file" > "$FIXTURE/active"
                cat "$FIXTURE/active" >> "$FIXTURE/updates"
              else
                touch "$FIXTURE/unexpected"
                return 1
              fi
              ;;
            inspect:--format)
              printf 'true healthy %s sha256:%064d\n' "$(cat "$FIXTURE/active")" 0
              ;;
            ps:--no-trunc)
              printf '%064d ai-service\n%064d api-gateway\n%064d auth-service\n' 1 2 3
              if [[ "$SCENARIO" == concurrent && -f "$FIXTURE/updates" ]]; then
                printf '%064d hr-service\n' 5
              else
                printf '%064d hr-service\n' 4
              fi
              ;;
            exec:aaaaaaaaaaaa)
              if [[ "$SCENARIO" != missing_assets ]]; then printf '/app/.next/static/chunks/fixture.js\n'; fi
              ;;
            *)
              touch "$FIXTURE/unexpected"
              return 1
              ;;
          esac
        }
      `;
      try {
        const result = spawnSync(
          'bash',
          [
            '-c',
            mocks + '\n' + host.replace(/^deploy_path=.*$/m, 'deploy_path="$FIXTURE"'),
            'test',
            recovery,
          ],
          {
            env: {
              PATH: process.env.PATH,
              FIXTURE: fixture,
              SCENARIO: scenario,
              CANDIDATE: staged,
            },
            encoding: 'utf8',
            timeout: 8000,
          },
        );
        const updates = (() => {
          try {
            return readFileSync(join(fixture, 'updates'), 'utf8').trim().split('\n');
          } catch {
            return [];
          }
        })();
        expect(() => readFileSync(join(fixture, 'unexpected'))).toThrow();
        return { ...result, updates, env: readFileSync(envFile, 'utf8'), original };
      } finally {
        rmSync(fixture, { recursive: true, force: true });
      }
    }

    it('shares DEV deployment serialization and keeps the host and image inputs fixed', () => {
      expect(workflow).toContain('group: deploy-dev-${{ github.ref }}');
      expect(webJob).toContain("github.ref == 'refs/heads/dev'");
      expect(webJob).toContain('inputs.web_reviewed && !inputs.ai_live');
      expect(workflow).toContain('!inputs.web_reviewed && (');
      expect(workflow).toContain("steps.reviewed-web-setup.outputs.only != 'true'");
      expect(workflow).toContain('.name == "Deploy to Dev" and .conclusion == "success"');
      expect(workflow).toContain(
        'git cat-file -e "$PREVIOUS_PUSH:.github/scripts/deploy-dev-reviewed-web.sh"',
      );

      expect(webJob).toContain('StrictHostKeyChecking=yes');
      expect(webJob).not.toContain('DATABASE_URL');
      expect(host).toContain('flock -n 9');
      expect(script).toContain('flock -n 9');
      expect(script).toContain('nextjs-web@sha256:');
      expect(host).toContain(
        createHash('sha256')
          .update(readFileSync(join(root, 'infrastructure/docker-compose.dev.yml')))
          .digest('hex'),
      );
    });

    it('replaces only nextjs with the reviewed cached digest and changes only its image setting', () => {
      const result = run('healthy');
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(result.updates).toEqual([staged]);
      expect(result.env).toBe(result.original.replace(prior, staged));
    });

    it.each(['missing', 'drift', 'locked'])(
      'does not replace anything when preflight is %s',
      (scenario) => {
        const result = run(scenario);
        expect(result.status).toBe(1);
        expect(result.updates).toEqual([]);
        expect(result.env).toBe(result.original);
      },
    );

    it('rejects a deployment with recovery disabled', () => {
      const result = run('healthy', 'false');
      expect(result.status).toBe(1);
      expect(result.updates).toEqual([]);
      expect(result.env).toBe(result.original);
    });

    it.each(['missing_assets', 'concurrent'])(
      'restores nextjs when verification fails: %s',
      (scenario) => {
        const result = run(scenario);
        expect(result.status).toBe(1);
        expect(result.updates).toEqual([staged, prior]);
        expect(result.stderr).toContain('restored the previous healthy image');
        expect(result.env).toBe(result.original);
      },
    );
  });

  it('preserves historical workflow structure, migration/seed blocks and existing health checks', () => {
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    expect(workflow).toContain('needs.detect-changes.outputs.changed');
    expect(workflow).toContain('base: ${{ steps.baseline.outputs.sha }}');
    expect(workflow).toContain('git merge-base --is-ancestor');
    expect(workflow).toContain('continue-on-error: true');
    expect(workflow).toContain('dev-ai-shared-database-target.cjs');
    const compose = readFileSync(join(root, 'infrastructure/docker-compose.dev.yml'), 'utf8');
    expect(
      hash(
        compose
          .replace(/^ {2}ai-admission-redis:[\s\S]*?(?=^ {2}api-gateway:)/m, '')
          .replace('      - ai-admission\n', '')
          .replace('    volumes:\n      - ../.dev-ai-egress:/run/workphelo-ai-egress:ro\n', '')
          .replace('      start_period: 1200s\n', '      start_period: 240s\n')
          .replace(/^secrets:\n {2}ai-admission-acl:\n {4}file:[^\n]*\n\n/m, '')
          .replace(/^ {2}ai-admission:\n {4}internal: true\n/m, '')
          .replace(/^ {2}ai_admission_data:\n {4}name: workphelo-dev-ai-admission-data\n/m, ''),
      ),
    ).toBe('2b80ffb0815397b3e20771bc179e411edc0ff1a3022e889ddfc96a617185acf8');
    const normalDatabaseBlock = (section: string, next: string) => {
      const block = script.split(`section "${section}"`)[1].split(`section "${next}"`)[0];
      expect(block).toContain('if [[ "$recovery_skip_migrations_and_seeds" == true ]]; then');
      const normal = block.split('\nelse\n')[1].replace(/\nfi\n\n$/, '');
      return '\n' + normal.replace(/^ {2}/gm, '') + '\n\n';
    };
    const recoveryMigrationCheck = script
      .split('section "Database Migrations"')[1]
      .split('\nelse\n')[0];
    expect(recoveryMigrationCheck).toContain('prisma@5.22.0 migrate status');
    expect(recoveryMigrationCheck).not.toContain('migrate deploy');
    expect(hash(normalDatabaseBlock('Database Migrations', 'Deploy'))).toBe(
      'fef009e7b7f442b49269363530a6d36662344e6fe561aa3fdf9cb3111753dd85',
    );
    expect(hash(normalDatabaseBlock('Database Seed', 'Reachability'))).toBe(
      '2a57559423e9f7c74b29aa77be46cb367c71a5acdd43a64be110a92b5085a6f1',
    );
    expect(script).toContain('DEV AI live rollout requires ERP migration and seed recovery mode');
    expect(workflow).toContain(
      'DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS: ${{ vars.DEV_RECOVERY_SKIP_MIGRATIONS_AND_SEEDS }}',
    );
    expect(compose.split('\n  auth-service:\n')[1].split('\n  hr-service:')[0]).toContain(
      'start_period: 1200s',
    );
    expect(
      hash(
        script
          .split('\n')
          .filter(
            (line) =>
              /^(wait_for_http_ok|wait_for_container_health) /.test(line) &&
              !line.startsWith('wait_for_container_health ai-service'),
          )
          .join('\n'),
      ),
    ).toBe('49495ba088e499d1564417bdb06c5a269dd5d257768441177cdc9d8e5157c13b');
    for (const value of [
      'dev-deployment-plan',
      'DEV_DATABASE_OPERATIONS_APPROVED_SHA',
      '.dev-deploy/',
    ])
      expect(workflow + script).not.toContain(value);
    const helper = join(root, '.github/scripts/deploy-common.sh');
    const resolve = (changed: string) =>
      execFileSync(
        'bash',
        [
          '-c',
          'source "$1"; read_env_value() { return 1; }; resolve_image_ref unused AI_SERVICE_IMAGE ai-service ai-service dev',
          'fixture',
          helper,
        ],
        {
          env: {
            ...process.env,
            IMAGE_PREFIX: 'ghcr.io/datrix-tech-solutions/work-phelo',
            BUILD_SHA: 'a'.repeat(40),
            CHANGED_SERVICES: changed,
          },
          encoding: 'utf8',
        },
      );
    // The initial release explicitly selects AI, so a missing host inventory
    // cannot cause adoption of the mutable fallback.
    expect(resolve('["ai-service"]')).toBe(
      'ghcr.io/datrix-tech-solutions/work-phelo/ai-service:' + 'a'.repeat(40) + '\n',
    );
  });
});

const expectedGuidanceV3 = {
  version: 'workphelo-in-app-guidance-v3',
  entries: [
    {
      id: 'getting-started',
      question: 'How do I get started with WorkPhelo?',
      answer:
        'Open your organization’s WorkPhelo sign-in page and sign in with your WorkPhelo email and password. Use the workspace navigation to open the modules available to you. If you’re missing a module you need, ask your WorkPhelo administrator to check your access.',
    },
    {
      id: 'employee-records-and-access',
      question: 'How are employee records different from user access?',
      answer:
        'An employee record holds HR information. A WorkPhelo user account provides sign-in access. Adding an employee record, even with a work email, does not grant that access. If you have permission to invite users, you can select “Give this employee system access” when adding the employee to request system access and a setup invitation. For changes to existing access, contact your WorkPhelo administrator.',
    },
    {
      id: 'reset-workspace-password',
      question: 'How do I reset my WorkPhelo password?',
      answer:
        'On your organization’s sign-in page, select “Forgot your Password?”. Enter the email address you use for that workspace and select “Send Reset Link”. If the email arrives, open the link, enter and confirm your new password, and select “Update Password”. If the email does not arrive, check your spam folder and confirm you are using the right workspace and email address. If the link has expired, request a new one.',
    },
    {
      id: 'hr-request-leave',
      question: 'How do I request leave for myself?',
      answer:
        'From your HR home dashboard, select “Request Leave”. Choose a leave type available to you and enter the start and end dates. Select “Submit Request”, then open “My Leave” to check the status after a successful submission. If your leave type requires a supporting document, contact HR for help before submitting.',
    },
  ],
};

describe('Actual Gateway -> AI with DEV eligibility-only configuration', () => {
  const original = process.env;
  let ai: INestApplication<Server>, gateway: INestApplication<Server>, auth: Server;
  let allowed = true;
  const outboundCoordinator = jest.spyOn(outbound, 'createOutboundCoordinator');
  const database = jest.fn(() => {
    throw new Error('Database forbidden');
  });
  const infer = jest.fn(() => {
    throw new Error('Inference forbidden');
  });
  const admit = jest.fn(() => {
    throw new Error('Redis admission forbidden');
  });
  const token = (claims: Record<string, unknown> = {}) =>
    jwt.sign(
      {
        sub: 'synthetic-user',
        tenantId: 'synthetic-tenant',
        ...claims,
      },
      secret,
      { expiresIn: 60 },
    );

  beforeAll(async () => {
    process.env = deployedAiEnv();
    const module = await Test.createTestingModule({
      imports: [AppModule.register({ ignoreEnvFile: true })],
    })
      .overrideProvider(AI_CLIENT_FACTORY)
      .useValue(database)
      .overrideProvider(INFERENCE_PROVIDER)
      .useValue({ generateText: infer })
      .compile();
    ai = module.createNestApplication({ logger: false, bodyParser: false });
    configureApplication(ai, () => undefined);
    await ai.listen(0, '127.0.0.1');
    auth = createServer((_req, res) => {
      if (!allowed) {
        res.writeHead(401).end();
        return;
      }
      // Auth current-state is a controlled stub, not a real login or shared DB.
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          user: {
            id: 'synthetic-user',
            tenantId: 'synthetic-tenant',
            role: 'EMPLOYEE',
            email: '',
            tenantSlug: 'synthetic',
            tenantName: 'Synthetic',
            firstName: 'Test',
            moduleConfig: {},
            featureConfig: {},
          },
          permissions: [],
        }),
      );
    });
    await new Promise<void>((resolve) => auth.listen(0, '127.0.0.1', resolve));
    const address = auth.address();
    if (!address || typeof address === 'string') throw Error('No Auth fixture port');
    process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${address.port}`;
    process.env.AI_SERVICE_URL = await ai.getUrl();
    process.env.AI_REQUEST_SIGNING_ENABLED = 'false';
    const gw = await Test.createTestingModule({
      controllers: [ProxyController],
      providers: [{ provide: AiRateAdmission, useValue: { admit } }],
    }).compile();
    gateway = gw.createNestApplication({ logger: false, bodyParser: false });
    gateway.use(cookieParser());
    gateway.use(aiConversationJsonBoundary());
    await gateway.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await gateway?.close();
    await ai?.close();
    if (auth) await new Promise<void>((resolve) => auth.close(() => resolve()));
    process.env = original;
    expect(database).not.toHaveBeenCalled();
    expect(infer).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
    expect(outboundCoordinator).not.toHaveBeenCalled();
    outboundCoordinator.mockRestore();
  });
  it('starts healthy/ready with real inference unavailable and no persistence', async () => {
    await request(ai.getHttpServer())
      .get('/api/health')
      .expect(200, { status: 'ok', service: 'ai-service' });
    await request(ai.getHttpServer())
      .get('/api/ready')
      .expect(200, { status: 'ready', service: 'ai-service', inferenceAvailable: false });
  });
  it.each(['Bearer', 'cookie'])(
    'serves eligibility via %s with a Gateway-generated bound assertion',
    async (mode) => {
      const call = request(gateway.getHttpServer()).get('/api/v1/ai/eligibility');
      if (mode === 'cookie') call.set('Cookie', `access_token=${token()}`);
      else call.set('Authorization', `Bearer ${token()}`);
      await call.expect(200, { eligible: true, inferenceAvailable: false });
    },
  );
  it('rejects unauthenticated requests and spoofed direct-service identity', async () => {
    await request(gateway.getHttpServer()).get('/api/v1/ai/eligibility').expect(401);
    await request(ai.getHttpServer())
      .get('/api/eligibility')
      .set('Authorization', `Bearer ${token()}`)
      .set('x-gateway-auth-context', 'forged')
      .expect(401);
  });
  it('fails closed when Auth rejects the current session', async () => {
    allowed = false;
    try {
      await request(gateway.getHttpServer())
        .get('/api/v1/ai/eligibility')
        .set('Authorization', `Bearer ${token()}`)
        .expect(401);
    } finally {
      allowed = true;
    }
  });
  it('rejects careers-scoped sessions', async () => {
    await request(gateway.getHttpServer())
      .get('/api/v1/ai/eligibility')
      .set('Authorization', `Bearer ${token({ scope: 'careers' })}`)
      .expect(403);
  });
  it.each(['Bearer', 'cookie'])(
    'serves the exact v3 in-app publication bytes via %s while execution is disabled',
    async (mode) => {
      const call = request(gateway.getHttpServer()).get('/api/v1/ai/guidance');
      if (mode === 'cookie') call.set('Cookie', `access_token=${token()}`);
      else call.set('Authorization', `Bearer ${token()}`);
      await call
        .expect('Cache-Control', 'no-store')
        .expect(200, JSON.stringify(expectedGuidanceV3));
    },
  );

  it.each([false, true])(
    'keeps drafts and withdrawals private (publish fixture: %s)',
    async (publish) => {
      const release = guidance.IN_APP_GUIDANCE_RELEASE;
      const version = 'workphelo-in-app-guidance-v3';
      const [{ id, question }] = PRODUCT_GUIDANCE_CATALOG.entries;
      const answer = 'Reviewed guidance fixture.';
      const override = jest.replaceProperty(guidance, 'IN_APP_GUIDANCE_RELEASE', {
        ...release,
        version,
        entries: release.entries.map((entry, index) => {
          if (publish && index === 0) return { id: entry.id, status: 'published' as const, answer };
          if (index === 1) return { id: entry.id, status: 'withdrawn' as const, answer: null };
          return { id: entry.id, status: 'draft' as const, answer: null };
        }),
      });
      try {
        await request(gateway.getHttpServer())
          .get('/api/v1/ai/guidance')
          .set('Authorization', `Bearer ${token()}`)
          .expect('Cache-Control', 'no-store')
          .expect(
            200,
            publish
              ? { version, entries: [{ id, question, answer }] }
              : { version: null, entries: [] },
          );
      } finally {
        override.restore();
      }
    },
  );

  it('returns the sanitized unavailable response for an invalid release', async () => {
    const release = guidance.IN_APP_GUIDANCE_RELEASE;
    const override = jest.replaceProperty(guidance, 'IN_APP_GUIDANCE_RELEASE', {
      ...release,
      entries: release.entries.slice(1),
    });
    try {
      await request(gateway.getHttpServer())
        .get('/api/v1/ai/guidance')
        .set('Authorization', `Bearer ${token()}`)
        .expect('Cache-Control', 'no-store')
        .expect(503, { message: 'Product guidance is unavailable', statusCode: 503 });
    } finally {
      override.restore();
    }
  });

  it('checks current session, access scope and tenant through the existing boundary', async () => {
    const path = '/api/v1/ai/guidance';
    const server = gateway.getHttpServer();
    await request(server).get(path).expect('Cache-Control', 'no-store').expect(401);
    await request(server)
      .get(path)
      .set('Authorization', `Bearer ${token({ scope: 'careers' })}`)
      .expect(403);
    await request(server)
      .get(path)
      .set('Authorization', `Bearer ${token({ tenantId: 'other-tenant' })}`)
      .expect(403);
    allowed = false;
    try {
      await request(server).get(path).set('Authorization', `Bearer ${token()}`).expect(401);
    } finally {
      allowed = true;
    }
  });

  it('strips spoofed Gateway context and denies direct forged AI identity', async () => {
    const headers = {
      'x-gateway-auth-context': 'forged-assertion',
      'x-gateway-permissions-signature': 'forged-permissions',
      'x-tenant-id': 'other-tenant',
      'x-user-role': 'SUPER_ADMIN',
      'x-user-permissions': '["spoofed"]',
    };
    const qualified = { ...headers, Authorization: `Bearer ${token()}` };
    await request(gateway.getHttpServer()).get('/api/v1/ai/guidance').set(headers).expect(401);
    await request(gateway.getHttpServer())
      .get('/api/v1/ai/guidance')
      .set(qualified)
      .expect('Cache-Control', 'no-store')
      .expect(200, expectedGuidanceV3);
    await request(ai.getHttpServer())
      .get('/api/guidance')
      .set(qualified)
      .expect('Cache-Control', 'no-store')
      .expect(401);
  });

  it.each([
    ['/api/guidance?question=private-fixture', false],
    ['/api/guidance', true],
  ])(
    'rejects unexpected input at the AI controller after trusted authentication (%s)',
    async (path, withBody) => {
      const accessToken = token();
      const permissions = '[]';
      const hash = (value: string) => createHash('sha256').update(value).digest('hex');
      const assertion = jwt.sign(
        {
          user: {
            id: 'synthetic-user',
            tenantId: 'synthetic-tenant',
            role: 'EMPLOYEE',
            email: '',
            tenantSlug: 'synthetic',
            tenantName: 'Synthetic',
            firstName: 'Test',
            moduleConfig: {},
            featureConfig: {},
          },
          permissionsHash: hash(permissions),
          tokenHash: hash(accessToken),
        },
        secret,
        { issuer: 'workphelo-gateway', audience: 'ai', expiresIn: 30 },
      );
      const call = request(ai.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${accessToken}`)
        .set('x-gateway-auth-context', assertion)
        .set('x-user-permissions', permissions);
      if (withBody) call.send({ question: 'private-fixture' });
      const response = await call.expect('Cache-Control', 'no-store').expect(400);
      expect(response.text).not.toContain('private-fixture');
    },
  );

  it('rejects unexpected Gateway methods, aliases, input and bodies without echoing them', async () => {
    const server = gateway.getHttpServer();
    const path = '/api/v1/ai/guidance';
    const authorization = `Bearer ${token()}`;
    await request(server).head(path).set('Authorization', authorization).expect(404);
    await request(server).post(path).set('Authorization', authorization).send({}).expect(404);
    await request(server)
      .get(path + '/')
      .set('Authorization', authorization)
      .expect(404);
    const query = await request(server)
      .get(path + '?question=private-fixture')
      .set('Authorization', authorization)
      .expect('Cache-Control', 'no-store')
      .expect(400);
    expect(query.text).not.toContain('private-fixture');
    await request(server)
      .get(path)
      .set('Authorization', authorization)
      .send({ question: 'private-fixture' })
      .expect(400);
  });

  it('keeps conversations, inference and internal public probes unavailable', async () => {
    await request(gateway.getHttpServer()).post('/api/v1/ai/conversations').send({}).expect(503);
    await request(gateway.getHttpServer())
      .post('/api/v1/ai/conversations')
      .set('Authorization', `Bearer ${token()}`)
      .send({})
      .expect(503);
    await request(ai.getHttpServer()).get('/api/conversations').expect(503);
    await request(ai.getHttpServer()).post('/api/inference').send({}).expect(404);
    await request(gateway.getHttpServer())
      .get('/api/v1/ai/health')
      .set('Authorization', `Bearer ${token()}`)
      .expect(404);
  });
});
