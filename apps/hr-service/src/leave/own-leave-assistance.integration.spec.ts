import 'reflect-metadata';
import { createServer, Server } from 'node:http';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import {
  OWN_LEAVE_HR_PATH,
  OWN_LEAVE_PUBLIC_PATH,
  OWN_LEAVE_PERMISSION,
} from '@work-phelo/config';
import { PrismaService } from '../prisma/prisma.service';
import { OwnLeaveAssistanceController } from './own-leave-assistance.controller';
import { OwnLeaveAssistanceService } from './own-leave-assistance.service';
import { OwnLeaveReplayService } from './own-leave-replay.service';

const loadGateway = require;
const { ProxyController } = loadGateway(
  '../../../api-gateway/src/proxy/proxy.controller',
) as {
  ProxyController: Type<object>;
};
const secret = 'synthetic-gateway-signing-key';
const tenantId = '6b54baf5-3b70-47e1-a9ab-7fd366139f11';
const userId = 'a620c115-95e8-41f6-aa52-be1dd580b049';
const annualType = '1d53ef21-b6c1-4c0a-96e9-24e2f46cf3c1';
const employeeId = '093eb720-442b-4d27-8b03-b644809adaec';

describe('local own leave through the real Gateway and HR controller', () => {
  let hr: INestApplication;
  let gateway: INestApplication;
  let auth: Server;
  let directory: string;
  let auditPath: string;
  let hrUrl: string;
  let lookups: number;
  let permissions: string[];
  let revokeAfterFirstAuth: boolean;
  let role: string;
  let authTenant: string;
  let lastProof: Headers;
  let upstreamOverride: Response | undefined;
  const claims = new Set<string>();
  const replay = {
    claim: jest.fn(async (reference: string) => {
      if (claims.has(reference)) return false;
      claims.add(reference);
      return true;
    }),
  };
  const tx = {
    $executeRaw: jest.fn<Promise<number>, [TemplateStringsArray]>(),
    $queryRaw: jest.fn<Promise<unknown>, [TemplateStringsArray]>(),
    employee: { findFirst: jest.fn<Promise<unknown>, [unknown]>() },
    leaveBalance: { findMany: jest.fn<Promise<unknown>, [unknown]>() },
  };
  const database = {
    $transaction: jest.fn(
      async (operation: (client: typeof tx) => Promise<unknown>) =>
        operation(tx),
    ),
  };
  const nativeFetch = global.fetch.bind(global);
  const access = () =>
    jwt.sign({ sub: userId, tenantId }, secret, { expiresIn: 60 });
  const listen = (app: INestApplication) => app.listen(0, '127.0.0.1');

  beforeAll(async () => {
    auth = createServer((_req, res) => {
      lookups++;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          user: {
            id: userId,
            tenantId: authTenant,
            role,
            email: 'synthetic@example.invalid',
            tenantName: 'Synthetic workspace',
            tenantSlug: 'synthetic',
            firstName: 'User',
            moduleConfig: { hr: true },
            featureConfig: { hr: { leave: true } },
          },
          permissions: revokeAfterFirstAuth && lookups > 1 ? [] : permissions,
        }),
      );
    });
    await new Promise<void>((resolve) => auth.listen(0, '127.0.0.1', resolve));
    const address = auth.address();
    if (!address || typeof address === 'string')
      throw new Error('Synthetic Auth server unavailable');
    const authUrl = `http://127.0.0.1:${address.port}`;
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      DEPLOY_ENV: 'local',
      JWT_SECRET: secret,
      AUTH_SERVICE_URL: authUrl,
      NOTIFICATION_SERVICE_URL: authUrl,
      OWN_LEAVE_PROTOTYPE_ENABLED: 'true',
      OWN_LEAVE_PROTOTYPE_TENANT_ID: tenantId,
      OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID: annualType,
    });
    hr = (
      await Test.createTestingModule({
        controllers: [OwnLeaveAssistanceController],
        providers: [
          OwnLeaveAssistanceService,
          { provide: OwnLeaveReplayService, useValue: replay },
          { provide: PrismaService, useValue: database },
        ],
      }).compile()
    ).createNestApplication({ logger: false });
    await listen(hr);
    hrUrl = await hr.getUrl();
    process.env.HR_SERVICE_URL = hrUrl;
    gateway = (
      await Test.createTestingModule({
        controllers: [ProxyController],
      }).compile()
    ).createNestApplication({ logger: false });
    await listen(gateway);
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url !== hrUrl + OWN_LEAVE_HR_PATH)
        throw new Error('Unexpected outbound request');
      lastProof = new Headers(init?.headers);
      return upstreamOverride ?? nativeFetch(input, init);
    });
  });

  beforeEach(async () => {
    lookups = 0;
    upstreamOverride = undefined;
    process.env.NODE_ENV = 'test';
    role = 'EMPLOYEE';
    permissions = [OWN_LEAVE_PERMISSION];
    authTenant = tenantId;
    revokeAfterFirstAuth = false;
    process.env.OWN_LEAVE_PROTOTYPE_ENABLED = 'true';
    process.env.DEPLOY_ENV = 'local';
    directory = await mkdtemp(join(tmpdir(), 'own-leave-integration-'));
    await chmod(directory, 0o700);
    auditPath = join(directory, 'audit.jsonl');
    await writeFile(auditPath, '', { mode: 0o600 });
    process.env.OWN_LEAVE_PROTOTYPE_STATE_DIR = directory;
    claims.clear();
    replay.claim.mockClear();
    database.$transaction.mockClear();
    tx.$executeRaw.mockReset().mockResolvedValue(0);
    tx.$queryRaw.mockReset().mockResolvedValue([{ mode: 'on' }]);
    tx.employee.findFirst.mockReset().mockResolvedValue({
      id: employeeId,
      employmentType: 'FULL_TIME',
      gender: null,
      hireDate: new Date('2020-01-01Z'),
    });
    tx.leaveBalance.findMany.mockReset().mockResolvedValue([
      {
        totalDays: 24,
        usedDays: 8,
        pendingDays: 16,
        remainingDays: 0,
        leaveType: { isAccrued: false },
        privateFixture: 'must not be disclosed',
      },
    ]);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  afterAll(async () => {
    await gateway?.close();
    await hr?.close();
    if (auth) await new Promise<void>((resolve) => auth.close(() => resolve()));
    jest.restoreAllMocks();
  });

  const send = (path = OWN_LEAVE_PUBLIC_PATH) =>
    request(gateway.getHttpServer() as Server)
      .get(path)
      .set('Authorization', 'Bearer ' + access());

  it('returns exactly the four-field projection using signed current scope, no-store, and no writes', async () => {
    const response = await send()
      .set('x-user-id', 'different-user')
      .set('x-tenant-id', 'different-tenant')
      .set('x-gateway-auth-context', 'fake-proof')
      .expect('Cache-Control', 'no-store, private')
      .expect(200);
    expect(response.body).toEqual({
      status: 'available',
      year: new Date().getUTCFullYear(),
      availableDays: 0,
      asOf: expect.any(String) as string,
    });
    expect(lookups).toBe(2);
    expect(tx.$executeRaw.mock.calls.map(([query]) => query.join(''))).toEqual([
      'SET TRANSACTION READ ONLY',
    ]);
    expect(tx.employee.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId,
          tenantId,
          offboardedAt: null,
        }),
      }),
    );
    expect(tx.leaveBalance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          employeeId,
          tenantId,
          leaveTypeId: annualType,
          employee: expect.objectContaining({ userId, tenantId }),
          leaveType: expect.objectContaining({ tenantId, isActive: true }),
        }),
        take: 2,
      }),
    );
    const audit = await readFile(auditPath, 'utf8');
    expect(JSON.stringify(response.body)).not.toContain('privateFixture');
    expect(audit).not.toMatch(
      /availableDays|privateFixture|Bearer|synthetic@example/,
    );
    expect(audit).toContain('"outcome":"ready"');
  });

  it('withholds a duplicate signed request before reaching PostgreSQL', async () => {
    await send().expect(200);
    await request(hr.getHttpServer() as Server)
      .get(OWN_LEAVE_HR_PATH)
      .set(Object.fromEntries(lastProof.entries()))
      .expect(503);
    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(replay.claim.mock.calls[0]).toEqual(replay.claim.mock.calls[1]);
  });

  it('withholds the result before any query when the replay store denies the claim', async () => {
    replay.claim.mockResolvedValueOnce(false);
    await send().expect(503);
    expect(database.$transaction).not.toHaveBeenCalled();
    expect(await readFile(auditPath, 'utf8')).toBe('');
  });

  it.each(['expired', 'wrong operation', 'wrong path', 'wrong permission'])(
    'rejects %s authorization',
    async (kind) => {
      await send().expect(200);
      const raw = lastProof.get('x-gateway-auth-context')!;
      const proof = jwt.decode(raw) as jwt.JwtPayload;
      if (kind === 'expired') {
        proof.iat = Math.floor(Date.now() / 1000) - 20;
        proof.exp = proof.iat + 10;
      }
      if (kind === 'wrong operation') proof.operation = 'other';
      if (kind === 'wrong path') proof.path = '/leave/balances/me';
      if (kind === 'wrong permission')
        lastProof.set('x-user-permissions', '[]');
      // A new nonce ensures that a replay rejection cannot mask a proof failure.
      proof.jti = 'dfad524b-675d-46af-ad88-ee00ef0693c0';
      lastProof.set('x-gateway-auth-context', jwt.sign(proof, secret));
      await request(hr.getHttpServer() as Server)
        .get(OWN_LEAVE_HR_PATH)
        .set(Object.fromEntries(lastProof.entries()))
        .expect(401);
      expect(database.$transaction).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the endpoint off when hosted or when the local flag is absent', async () => {
    process.env.DEPLOY_ENV = 'dev';
    await send().expect(404);
    process.env.DEPLOY_ENV = 'local';
    process.env.NODE_ENV = 'production';
    await send().expect(404);
    process.env.NODE_ENV = 'test';
    delete process.env.OWN_LEAVE_PROTOTYPE_ENABLED;
    await send().expect(404);
    expect(lookups).toBe(0);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated browsers, user selectors, alternate methods and cross-site reads', async () => {
    await request(gateway.getHttpServer() as Server)
      .get(OWN_LEAVE_PUBLIC_PATH)
      .expect(401);
    await send(OWN_LEAVE_PUBLIC_PATH + '?employeeId=private').expect(400);
    await request(gateway.getHttpServer() as Server)
      .post(OWN_LEAVE_PUBLIC_PATH)
      .send({ tenantId })
      .expect(400);
    await send().set('Sec-Fetch-Site', 'cross-site').expect(400);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('denies stale or administrative grants without an explicit own-leave permission', async () => {
    role = 'TENANT_ADMIN';
    permissions = ['leave:VIEW'];
    await send().expect(403);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('withholds the result when permission is revoked during the read', async () => {
    revokeAfterFirstAuth = true;
    const response = await send().expect(403);
    expect(response.body).toEqual({ status: 'unavailable' });
    expect(lookups).toBe(2);
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('never returns unexpected HR fields or an oversized downstream response', async () => {
    upstreamOverride = Response.json({
      status: 'available',
      year: new Date().getUTCFullYear(),
      availableDays: 3,
      asOf: new Date().toISOString(),
      employeeName: 'private fixture',
    });
    await send().expect(503, { status: 'unavailable' });
    upstreamOverride = Response.json({ privateField: 'x'.repeat(1024) });
    await send().expect(503, { status: 'unavailable' });
  });

  it('denies current Auth tenant mismatch before any HR query', async () => {
    authTenant = 'wrong-tenant';
    await send().expect(403);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('withholds a valid read when the mandatory outcome audit fails', async () => {
    tx.leaveBalance.findMany.mockImplementationOnce(async () => {
      await chmod(auditPath, 0o644);
      return [
        {
          totalDays: 24,
          usedDays: 0,
          pendingDays: 0,
          remainingDays: 24,
          leaveType: { isAccrued: false },
        },
      ];
    });
    await send().expect(503, { status: 'unavailable' });
    expect(tx.leaveBalance.findMany).toHaveBeenCalledTimes(1);
    expect(lookups).toBe(1);
  });

  it.each([
    'unlinked',
    'missing',
    'ambiguous',
    'no write barrier',
    'audit failed',
  ])('fails closed for %s data', async (reason) => {
    if (reason === 'unlinked') tx.employee.findFirst.mockResolvedValue(null);
    if (reason === 'missing') tx.leaveBalance.findMany.mockResolvedValue([]);
    if (reason === 'ambiguous')
      tx.leaveBalance.findMany.mockResolvedValue([{}, {}]);
    if (reason === 'no write barrier')
      tx.$queryRaw.mockResolvedValue([{ mode: 'off' }]);
    if (reason === 'audit failed') await chmod(auditPath, 0o644);
    const response = await send().expect(503);
    expect(response.body).toEqual({ status: 'unavailable' });
    if (reason === 'audit failed')
      expect(database.$transaction).not.toHaveBeenCalled();
    if (reason === 'no write barrier')
      expect(tx.employee.findFirst).not.toHaveBeenCalled();
  });
});
