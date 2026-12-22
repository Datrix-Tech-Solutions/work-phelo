/* eslint-disable @typescript-eslint/unbound-method -- Route methods are reflection targets, not unbound calls. */
import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission } from '@work-phelo/config';
import { RequestUser } from '@work-phelo/types';
import { Prisma } from '../../prisma/generated/client';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AnalyticsReportsController } from './analytics-reports.controller';
import { AnalyticsReportsService } from './analytics-reports.service';
import { SaveAnalyticsReportDto } from './dto/save-analytics-report.dto';

const user = (over: Partial<RequestUser> = {}) =>
  ({
    id: 'user-1',
    email: 'a@example.com',
    firstName: 'Ama',
    role: 'EMPLOYEE',
    tenantId: 'tenant-1',
    ...over,
  }) as RequestUser;

function setup() {
  const store = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn(),
    create: jest.fn().mockImplementation(({ data }: { data: object }) => data),
    update: jest.fn().mockImplementation(({ data }: { data: object }) => data),
    delete: jest.fn().mockResolvedValue({}),
  };
  const prisma = { analyticsReport: store };
  return { store, service: new AnalyticsReportsService(prisma as never) };
}

const body = (over: Partial<SaveAnalyticsReportDto> = {}) =>
  ({
    name: 'Monthly business performance',
    type: 'CHART',
    blocks: [
      { dataset: 'payroll', chartType: 'BAR' },
      { dataset: 'marketing.prospects', chartType: 'PIE' },
    ],
    ...over,
  }) as SaveAnalyticsReportDto;

describe('AnalyticsReportsService', () => {
  it('lists only the caller’s company, and only shared reports or their own', async () => {
    const { store, service } = setup();
    await service.list(user());
    expect(store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-1',
          OR: [{ visibility: 'EVERYONE' }, { createdBy: 'user-1' }],
        },
      }),
    );
  });

  it('saves a new report as private unless told otherwise', async () => {
    const { store, service } = setup();
    await service.create(user(), body());
    expect(store.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ visibility: 'PRIVATE' }),
    });
    await service.create(user(), body({ visibility: 'EVERYONE' }));
    expect(store.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ visibility: 'EVERYONE' }),
    });
  });

  it('saves analyses from different modules together, under the caller’s company', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue(null);
    await service.create(user(), body());
    expect(store.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        createdBy: 'user-1',
        createdByName: 'Ama',
        schemaVersion: 1,
        definition: {
          period: null,
          blocks: [
            { dataset: 'payroll', chartType: 'BAR' },
            { dataset: 'marketing.prospects', chartType: 'PIE' },
          ],
        },
      }),
    });
  });

  it('keeps each analysis’s id and size exactly as saved', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue(null);
    const blocks = [
      { id: 'a1', dataset: 'payroll', layout: { places: 2 as const } },
      { id: 'a2', dataset: 'marketing.clients' },
    ];
    await service.create(user(), body({ blocks }));
    expect(store.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ definition: { period: null, blocks } }),
    });
  });

  it('keeps filters set for the whole report, and clears them only when told to', async () => {
    const { store, service } = setup();
    const filters = [
      { dimension: 'department', op: 'notIn' as const, values: ['Sales'] },
    ];
    store.findFirst.mockResolvedValue(null);
    await service.create(user(), body({ filters }));
    expect(store.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        definition: expect.objectContaining({ filters }) as unknown,
      }),
    });

    const saved = {
      id: 'r1',
      name: 'N',
      type: 'CHART',
      createdBy: 'user-1',
      definition: { period: null, filters, blocks: [{ dataset: 'leave' }] },
    };
    store.findFirst.mockResolvedValue(saved);
    await service.update(user(), 'r1', { description: 'only this' });
    expect(store.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          definition: expect.objectContaining({ filters }) as unknown,
        }),
      }),
    );

    await service.update(user(), 'r1', { filters: [] });
    const cleared = (
      store.update.mock.calls.at(-1) as [{ data: { definition: object } }]
    )[0].data.definition;
    expect(cleared).not.toHaveProperty('filters');
  });

  it('does not decide which datasets exist: the module that runs them does', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue(null);
    await expect(
      service.create(
        user(),
        body({ blocks: [{ dataset: 'a.dataset.nobody.has' }] }),
      ),
    ).resolves.toBeDefined();
  });

  it('refuses a table report with more than one table', async () => {
    const { service } = setup();
    await expect(
      service.create(user(), body({ type: 'TABLE' })),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses a name another report in the company already has', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue({ id: 'other' });
    await expect(service.create(user(), body())).rejects.toThrow(
      ConflictException,
    );
    expect(store.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-1' }),
      }),
    );
  });

  it('turns a lost race on the unique name into the same conflict', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue(null);
    store.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(service.create(user(), body())).rejects.toThrow(
      ConflictException,
    );
  });

  it('cannot open a report from another company', async () => {
    const { store, service } = setup();
    store.findFirst.mockResolvedValue(null);
    await expect(
      service.get(user({ tenantId: 'tenant-2' }), 'report-1'),
    ).rejects.toThrow(NotFoundException);
    expect(store.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'report-1',
        tenantId: 'tenant-2',
        OR: [{ visibility: 'EVERYONE' }, { createdBy: 'user-1' }],
      },
    });
  });

  it('hides a private report from everyone but its author, admins included', async () => {
    const { store, service } = setup();
    // The query itself filters, so a private report that is not theirs is simply not found.
    store.findFirst.mockResolvedValue(null);
    const admin = user({ id: 'boss', role: 'TENANT_ADMIN' });
    await expect(service.get(admin, 'private-1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.update(admin, 'private-1', { description: 'x' }),
    ).rejects.toThrow(NotFoundException);
    await expect(service.remove(admin, 'private-1')).rejects.toThrow(
      NotFoundException,
    );
    expect(store.update).not.toHaveBeenCalled();
    expect(store.delete).not.toHaveBeenCalled();
  });

  describe('changing a report', () => {
    const existing = {
      id: 'report-1',
      name: 'Old',
      type: 'CHART',
      createdBy: 'author',
      definition: { period: null, blocks: [{ dataset: 'leave' }] },
    };

    it('lets only its author or an admin change or delete it', async () => {
      const { store, service } = setup();
      store.findFirst.mockResolvedValue(existing);
      await expect(
        service.update(user({ id: 'someone-else' }), 'report-1', {
          description: 'x',
        }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.remove(user({ id: 'someone-else' }), 'report-1'),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(user({ id: 'author' }), 'report-1', {
          description: 'x',
        }),
      ).resolves.toBeDefined();
      await expect(
        service.remove(user({ id: 'boss', role: 'TENANT_ADMIN' }), 'report-1'),
      ).resolves.toEqual({ message: 'Report deleted' });
    });

    it('lets only the author change who sees a report', async () => {
      const { store, service } = setup();
      store.findFirst.mockResolvedValue({
        ...existing,
        visibility: 'EVERYONE',
      });
      const admin = user({ id: 'boss', role: 'TENANT_ADMIN' });
      await expect(
        service.update(admin, 'report-1', { visibility: 'PRIVATE' }),
      ).rejects.toThrow(ForbiddenException);
      // An admin may still edit a shared report without touching who sees it.
      await expect(
        service.update(admin, 'report-1', {
          description: 'x',
          visibility: 'EVERYONE',
        }),
      ).resolves.toBeDefined();
      await service.update(user({ id: 'author' }), 'report-1', {
        visibility: 'PRIVATE',
      });
      expect(store.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ visibility: 'PRIVATE' }),
        }),
      );
    });

    it('keeps the saved analyses when only the name changes', async () => {
      const { store, service } = setup();
      store.findFirst
        .mockResolvedValueOnce(existing)
        .mockResolvedValueOnce(null);
      await service.update(user({ id: 'author' }), 'report-1', {
        name: 'Renamed',
      });
      expect(store.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Renamed',
            definition: { period: null, blocks: [{ dataset: 'leave' }] },
          }),
        }),
      );
    });

    it('re-checks the whole report when its type changes', async () => {
      const { store, service } = setup();
      store.findFirst.mockResolvedValue({
        ...existing,
        definition: {
          period: null,
          blocks: [{ dataset: 'leave' }, { dataset: 'payroll' }],
        },
      });
      await expect(
        service.update(user({ id: 'author' }), 'report-1', { type: 'TABLE' }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

describe('Saving a report through the real validation pipe', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const run = (value: unknown) =>
    pipe.transform(value, {
      type: 'body',
      metatype: SaveAnalyticsReportDto,
    }) as Promise<SaveAnalyticsReportDto>;

  it('accepts a report mixing HR and marketing analyses', async () => {
    await expect(
      run({
        name: 'Mixed',
        type: 'CHART',
        period: { from: '2026-01-01', to: '2026-12-31' },
        blocks: [
          {
            dataset: 'payroll',
            chartType: 'BAR',
            groupBy: { field: 'department' },
            measures: [{ field: 'netSalary', aggregation: 'sum' }],
            filters: [{ field: 'department', values: ['Finance'] }],
          },
          {
            dataset: 'marketing.pipeline',
            chartType: 'PIE',
            groupBy: { field: 'stage' },
            measures: [{ field: '__count', aggregation: 'count' }],
          },
        ],
      }),
    ).resolves.toBeDefined();
  });

  it('accepts an id and a size on each analysis, and nothing else made up', async () => {
    await expect(
      run({
        name: 'Sized',
        type: 'CHART',
        blocks: [
          { id: 'a1', dataset: 'payroll', layout: { places: 1.5 } },
          { id: 'a2', dataset: 'leave', layout: {} },
        ],
      }),
    ).resolves.toBeDefined();
  });

  it('accepts a height, a number format, and the single-figure and combined charts', async () => {
    await expect(
      run({
        name: 'Looks',
        type: 'CHART',
        blocks: [
          {
            dataset: 'leave',
            chartType: 'KPI',
            measures: [{ field: 'totalDays', aggregation: 'sum' }],
            layout: { height: 360 },
            display: { numberFormat: 'compact' },
          },
          {
            dataset: 'leave',
            chartType: 'COMBO',
            groupBy: { field: 'department' },
          },
        ],
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    ['a height that is not offered', { layout: { height: 300 } }],
    [
      'a number format that is not offered',
      { display: { numberFormat: 'words' } },
    ],
    ['an unknown display setting', { display: { colour: 'red' } }],
  ])('rejects %s', async (_label, extra) => {
    await expect(
      run({
        name: 'Bad',
        type: 'CHART',
        blocks: [{ dataset: 'leave', ...extra }],
      }),
    ).rejects.toBeDefined();
  });

  it('accepts filter operators and report-level filters', async () => {
    await expect(
      run({
        name: 'Filtered',
        type: 'CHART',
        filters: [{ dimension: 'department', op: 'notIn', values: ['Sales'] }],
        blocks: [
          {
            dataset: 'leave',
            filters: [
              { field: 'totalDays', op: 'between', values: ['2', '5'] },
              { field: 'department', values: ['Finance'] },
            ],
          },
        ],
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    [
      'an unknown operator',
      {
        name: 'F',
        type: 'CHART',
        blocks: [
          {
            dataset: 'x',
            filters: [{ field: 'a', op: 'like', values: ['1'] }],
          },
        ],
      },
    ],
    [
      'a whole-report filter with an operator it cannot do',
      {
        name: 'F',
        type: 'CHART',
        filters: [{ dimension: 'department', op: 'gt', values: ['1'] }],
        blocks: [{ dataset: 'x' }],
      },
    ],
    [
      'a whole-report filter naming a field instead of a dimension',
      {
        name: 'F',
        type: 'CHART',
        filters: [{ field: 'department', values: ['1'] }],
        blocks: [{ dataset: 'x' }],
      },
    ],
    [
      'more than ten whole-report filters',
      {
        name: 'F',
        type: 'CHART',
        filters: Array.from({ length: 11 }, () => ({
          dimension: 'd',
          values: [],
        })),
        blocks: [{ dataset: 'x' }],
      },
    ],
  ])('rejects %s', async (_label, value) => {
    await expect(run(value)).rejects.toBeDefined();
  });

  it.each([
    [
      'a size that is not a place count',
      { id: 'a', dataset: 'x', layout: { places: 3 } },
    ],
    [
      'an unknown layout property',
      { id: 'a', dataset: 'x', layout: { depth: 9 } },
    ],
    ['an id that is not text', { id: 5, dataset: 'x' }],
  ])('rejects %s', async (_label, block) => {
    await expect(
      run({ name: 'Bad', type: 'CHART', blocks: [block] }),
    ).rejects.toBeDefined();
  });

  it.each([
    ['no analyses', { name: 'Empty', type: 'CHART', blocks: [] }],
    [
      'an unknown top-level property',
      {
        name: 'Odd',
        type: 'CHART',
        blocks: [{ dataset: 'x' }],
        tenantId: 'other',
      },
    ],
    [
      'an unknown property inside an analysis',
      { name: 'Odd', type: 'CHART', blocks: [{ dataset: 'x', sql: 'drop' }] },
    ],
    [
      'more than twelve analyses',
      {
        name: 'Many',
        type: 'CHART',
        blocks: Array.from({ length: 13 }, () => ({ dataset: 'x' })),
      },
    ],
  ])('rejects %s', async (_label, value) => {
    await expect(run(value)).rejects.toBeDefined();
  });
});

describe('Who may use saved reports', () => {
  const ctx = (role: string, ruleAction?: string) => {
    const prisma = {
      resource: { findUnique: jest.fn().mockResolvedValue({ id: 'res' }) },
      userPermission: {
        findFirst: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { action: { in: string[] } } }) =>
              ruleAction && where.action.in.includes(ruleAction)
                ? { id: 'grant' }
                : null,
          ),
      },
      userPermissionSet: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const guard = new PermissionsGuard(new Reflector(), prisma as never);
    const context = {
      getHandler: () => AnalyticsReportsController.prototype.list,
      getClass: () => AnalyticsReportsController,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { id: 'u', tenantId: 't', role, permissions: [] },
        }),
      }),
    } as unknown as ExecutionContext;
    return { guard, context, prisma };
  };

  it('declares the Analytics permission for every route', () => {
    expect(
      Reflect.getMetadata('permissions', AnalyticsReportsController),
    ).toEqual([Permission.VIEW_HR_REPORTS]);
  });

  it('lets someone with Analytics access in, and checks the right resource', async () => {
    const { guard, context, prisma } = ctx('EMPLOYEE', 'VIEW');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.resource.findUnique).toHaveBeenCalledWith({
      where: { name: 'hr.reports' },
      select: { id: true },
    });
  });

  it('keeps everyone else out', async () => {
    const { guard, context } = ctx('EMPLOYEE');
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('lets company admins in', async () => {
    const { guard, context } = ctx('TENANT_ADMIN');
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });
});
