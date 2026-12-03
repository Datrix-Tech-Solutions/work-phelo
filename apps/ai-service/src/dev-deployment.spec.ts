import 'reflect-metadata';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { createServer, Server } from 'http';
import { join } from 'path';
import cookieParser from 'cookie-parser';
import { RequestHandler } from 'express';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { parseRuntimeEnv } from './config/runtime-env';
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
      match[2].replace('${JWT_SECRET}', secret),
    ]),
  );
}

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
    expect(script).toContain('AI_REQUEST_SIGNING_ENABLED=false');
    const compose = readFileSync(join(root, 'infrastructure/docker-compose.dev.yml'), 'utf8');
    const ai = compose.split('\n  ai-service:\n')[1].split('\n  api-gateway:')[0];
    expect(ai).not.toContain('ports:');
    expect(ai).not.toContain('depends_on:');
    expect(ai).toContain('AI_SERVICE_IMAGE');
    expect(ai).toContain('/api/ready');
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    expect(workflow).toContain('ai-service: ${{ steps.filter.outputs.ai-service }}');
    expect(workflow).toContain('dockerfile: apps/ai-service/Dockerfile');
    expect(workflow).toContain("- 'apps/ai-service/**'");
    const aiFilters = workflow
      .split('            ai-service:\n')[1]
      .split('            nextjs-web:')[0];
    for (const path of [
      '.github/scripts/deploy-dev.sh',
      '.github/workflows/deploy-dev.yml',
      'infrastructure/docker-compose.dev.yml',
    ])
      expect(aiFilters).toContain(`- '${path}'`);
  });
  it('preserves historical workflow structure, migration/seed blocks and existing health checks', () => {
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
    const withoutAi = workflow
      .replace(/^ {6}ai-service:.*\n/m, '')
      .replace(/^ {12}ai-service:\n(?: {14}.*\n)+/m, '')
      .replace(/^ {10}- service: ai-service\n {12}dockerfile: apps\/ai-service\/Dockerfile\n/m, '')
      .replace("              - '.github/scripts/deploy-dev.sh'\n", '')
      .replace("              - 'infrastructure/docker-compose.dev.yml'\n", '');
    expect(hash(withoutAi)).toBe(
      '773c7d3d33f43837c262bdf396f30bbe347cfb8328cdca6a97727bc7b88f70ac',
    );
    const compose = readFileSync(join(root, 'infrastructure/docker-compose.dev.yml'), 'utf8');
    expect(
      hash(
        compose.replace(
          /^ {2}# Eligibility only[^\n]*\n {2}ai-service:[\s\S]*?(?= {2}api-gateway:)/m,
          '',
        ),
      ),
    ).toBe('2b80ffb0815397b3e20771bc179e411edc0ff1a3022e889ddfc96a617185acf8');
    expect(
      hash(script.split('section "Database Migrations"')[1].split('section "Deploy"')[0]),
    ).toBe('fef009e7b7f442b49269363530a6d36662344e6fe561aa3fdf9cb3111753dd85');
    expect(
      hash(script.split('section "Database Seed"')[1].split('section "Reachability"')[0]),
    ).toBe('2a57559423e9f7c74b29aa77be46cb367c71a5acdd43a64be110a92b5085a6f1');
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
      'flock -n',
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
