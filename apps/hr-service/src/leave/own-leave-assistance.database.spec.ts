import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { OwnLeaveAssistanceService } from './own-leave-assistance.service';

const url = process.env.OWN_LEAVE_DISPOSABLE_DATABASE_URL;
const fixtureSuite = url ? describe : describe.skip;
const tenantId = 'synthetic-tenant';
const annualType = '1d53ef21-b6c1-4c0a-96e9-24e2f46cf3c1';
const employeeId = '093eb720-442b-4d27-8b03-b644809adaec';
const year = new Date().getUTCFullYear();

// No application migrations or seeds. Only this dedicated blank loopback
// fixture may be used. The disposable container owns its cleanup.
fixtureSuite('own leave PostgreSQL read barrier', () => {
  let db: PrismaService;
  let service: OwnLeaveAssistanceService;
  let state: string;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      target.protocol !== 'postgresql:' ||
      target.hostname !== '127.0.0.1' ||
      target.port !== '54418' ||
      target.username !== 'fixture' ||
      target.pathname !== '/workphelo_own_leave_fixture' ||
      target.searchParams.get('schema') !== 'hr'
    )
      throw new Error(
        'Use only the documented, blank own-leave PostgreSQL fixture',
      );

    db = new PrismaService({ datasources: { db: { url } } });
    const [identity] = await db.$queryRaw<
      { database: string; role: string; hrExists: boolean }[]
    >`
      SELECT current_database() AS database, current_user AS role,
             to_regnamespace('hr') IS NOT NULL AS "hrExists"`;
    if (
      identity?.database !== 'workphelo_own_leave_fixture' ||
      identity.role !== 'fixture' ||
      identity.hrExists
    )
      throw new Error('Own-leave fixture must be blank');

    await db.$executeRaw`CREATE SCHEMA hr`;
    await db.$executeRaw`CREATE TYPE hr."EmploymentStatus" AS ENUM ('ACTIVE', 'PROBATION', 'OFFBOARDED')`;
    await db.$executeRaw`CREATE TYPE hr."EmploymentType" AS ENUM ('FULL_TIME')`;
    await db.$executeRaw`CREATE TYPE hr."Gender" AS ENUM ('MALE', 'FEMALE')`;
    await db.$executeRaw`
      CREATE TABLE hr."Employee" (
        id text PRIMARY KEY, "tenantId" text NOT NULL, "userId" text,
        "employmentStatus" hr."EmploymentStatus" NOT NULL, "employmentType" hr."EmploymentType" NOT NULL,
        "offboardedAt" timestamp, gender hr."Gender", "hireDate" timestamp NOT NULL
      )`;
    await db.$executeRaw`
      CREATE TABLE hr."LeaveType" (
        id text PRIMARY KEY, "tenantId" text NOT NULL, "isActive" boolean NOT NULL,
        "isAccrued" boolean NOT NULL, "applicableTo" hr."EmploymentType"[] NOT NULL,
        "applicableGenders" hr."Gender"[] NOT NULL
      )`;
    await db.$executeRaw`
      CREATE TABLE hr."LeaveBalance" (
        id text PRIMARY KEY, "tenantId" text NOT NULL, "employeeId" text NOT NULL,
        "leaveTypeId" text NOT NULL, year integer NOT NULL,
        "totalDays" integer, "usedDays" integer, "pendingDays" integer, "remainingDays" integer
      )`;
    await db.$executeRaw`
      INSERT INTO hr."Employee" VALUES
        (${employeeId}, ${tenantId}, 'fixture-user', 'ACTIVE', 'FULL_TIME', NULL, NULL, '2020-01-01'),
        ('cross-tenant-employee', 'other-tenant', 'fixture-user', 'ACTIVE', 'FULL_TIME', NULL, NULL, '2020-01-01'),
        ('wrong-type-employee', ${tenantId}, 'wrong-type-user', 'ACTIVE', 'FULL_TIME', NULL, NULL, '2020-01-01')`;
    await db.$executeRaw`
      INSERT INTO hr."LeaveType" VALUES
        (${annualType}, ${tenantId}, TRUE, FALSE, '{}', '{}'),
        ('cross-tenant-type', 'other-tenant', TRUE, FALSE, '{}', '{}')`;
    await db.$executeRaw`
      INSERT INTO hr."LeaveBalance" VALUES
        ('zero', ${tenantId}, ${employeeId}, ${annualType}, ${year}, 24, 8, 16, 0),
        ('wrong-balance-tenant', 'other-tenant', ${employeeId}, ${annualType}, ${year}, 24, 0, 0, 24),
        ('wrong-link-tenant', ${tenantId}, 'cross-tenant-employee', ${annualType}, ${year}, 24, 0, 0, 24),
        ('wrong-type-tenant', ${tenantId}, 'wrong-type-employee', 'cross-tenant-type', ${year}, 24, 0, 0, 24)`;

    state = await mkdtemp(join(tmpdir(), 'own-leave-pg-'));
    await chmod(state, 0o700);
    await writeFile(join(state, 'audit.jsonl'), '', { mode: 0o600 });
    jest.replaceProperty(process, 'env', {
      ...process.env,
      JWT_SECRET: 'synthetic-only-key',
      OWN_LEAVE_PROTOTYPE_STATE_DIR: state,
      OWN_LEAVE_PROTOTYPE_TENANT_ID: tenantId,
      OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID: annualType,
    });
    service = new OwnLeaveAssistanceService(db, {
      claim: async () => true,
    });
  });

  afterAll(async () => {
    if (db) await db.$disconnect();
    if (state) await rm(state, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('rejects a write in a PostgreSQL read-only transaction', async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`UPDATE hr."LeaveBalance" SET "remainingDays" = 99 WHERE id = 'zero'`;
      }),
    ).rejects.toMatchObject({
      meta: expect.objectContaining({ code: '25006' }) as object,
    });
  });

  it('returns the zero owned balance and ignores inconsistent cross-tenant rows', async () => {
    await expect(
      service.read({ id: 'fixture-user', tenantId }, randomUUID()),
    ).resolves.toMatchObject({
      status: 'available',
      availableDays: 0,
      year,
    });
    await expect(
      service.read({ id: 'unlinked', tenantId }, randomUUID()),
    ).rejects.toThrow('Leave balance unavailable');
  });

  it('rejects a stored row attached to a leave type outside the tenant', async () => {
    process.env.OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID =
      'cba090fd-b7ad-46c5-89f5-5a6c08f142cc';
    const wrongType = process.env.OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID;
    try {
      // Corrupt fixture mapping/row to exercise the relation filter at ingress.
      await db.$executeRaw`UPDATE hr."LeaveType" SET id = ${wrongType} WHERE id = 'cross-tenant-type'`;
      await db.$executeRaw`UPDATE hr."LeaveBalance" SET "leaveTypeId" = ${wrongType} WHERE id = 'wrong-type-tenant'`;
      await expect(
        service.read({ id: 'wrong-type-user', tenantId }, randomUUID()),
      ).rejects.toThrow('Leave balance unavailable');
    } finally {
      process.env.OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID = annualType;
    }
    const [rows] = await db.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) AS count FROM hr."LeaveBalance"`;
    expect(rows.count).toBe(4n);
  });
});
