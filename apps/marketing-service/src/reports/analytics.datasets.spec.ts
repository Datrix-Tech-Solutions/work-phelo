import {
  EMPLOYEE_FILTER,
  PivotResult,
  ReportPeriod,
  describeCatalog,
  runBlock,
  validateBlock,
} from '@work-phelo/report-engine';
import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { ANALYTICS_DATASETS, AnalyticsSource } from './analytics.datasets';

type Query = { where: Record<string, unknown> };

/** A source whose database records each query and returns what the test hands it. */
const sourceFor = (
  permissions: string[] = [],
  results: Record<string, unknown[]> = {},
) => {
  const queries: Record<string, Query> = {};
  const prisma = new Proxy(
    {},
    {
      get: (_, model: string) => ({
        findMany: (query: Query) => {
          queries[model] = query;
          return Promise.resolve(results[model] ?? []);
        },
      }),
    },
  ) as unknown as PrismaService;
  const source: AnalyticsSource = {
    prisma,
    user: {
      id: 'me',
      tenantId: 'tenant-a',
      role: 'EMPLOYEE',
      permissions,
    } as unknown as RequestUser,
    namesFor: (_, ids) =>
      Promise.resolve(new Map(ids.map((id) => [id, `Rep ${id}`]))),
  };
  return { source, queries };
};

const dataset = (key: string) =>
  ANALYTICS_DATASETS.find((d) => d.key === `marketing.${key}`);

const load = async (
  key: string,
  source: AnalyticsSource,
  period: ReportPeriod = {},
) => dataset(key).load(source, 'tenant-a', period);

const mine = { assignedUserId: 'me' };
const onMyRecords = [
  { client: { is: mine } },
  { clientId: null, prospect: { is: mine } },
];

const cases = [
  ['prospects', 'marketingProspect', 'marketing.prospects.all:VIEW'],
  ['pipeline', 'marketingProspectProduct', 'marketing.prospects.all:VIEW'],
  ['clients', 'marketingClient', 'marketing.clients.all:VIEW'],
  [
    'interactions',
    'marketingProspectInteraction',
    'marketing.prospects.interactions.all:VIEW',
  ],
  ['followUps', 'marketingProspectFollowUp', 'marketing.follow-ups.all:VIEW'],
];

/** Whatever limits a query to one person's records, wherever the query puts it. */
const ownership = (where: Record<string, unknown>) => {
  const { prospect } = where as { prospect?: { assignedUserId?: string } };
  return where.assignedUserId ?? prospect?.assignedUserId ?? where.OR;
};

describe('marketing analytics access', () => {
  it.each(cases)(
    '%s shows only your own records without view-all',
    async (key, model) => {
      const { source, queries } = sourceFor();

      await load(key, source);

      expect(queries[model].where.tenantId).toBe('tenant-a');
      expect(ownership(queries[model].where)).toEqual(
        ['interactions', 'followUps'].includes(key) ? onMyRecords : 'me',
      );
    },
  );

  it.each(cases)(
    '%s shows the whole tenant with view-all',
    async (key, model, permission) => {
      const { source, queries } = sourceFor([permission]);

      await load(key, source);

      expect(queries[model].where.tenantId).toBe('tenant-a');
      expect(ownership(queries[model].where)).toBeUndefined();
    },
  );

  it('reads setting names from the same tenant', async () => {
    const { source, queries } = sourceFor();

    await load('prospects', source);

    expect(queries.marketingCrmSettingOption.where.tenantId).toBe('tenant-a');
    expect(queries.marketingPipelineStage.where.tenantId).toBe('tenant-a');
  });

  it('leaves converted prospects out of the pipeline', async () => {
    const { source, queries } = sourceFor();

    await load('pipeline', source);

    expect(queries.marketingProspectProduct.where.prospect).toMatchObject({
      client: { is: null },
    });
  });

  it('keeps the ownership rule when dates are chosen for clients', async () => {
    const { source, queries } = sourceFor();

    await load('clients', source, { from: new Date('2026-01-01') });

    expect(queries.marketingClient.where).toMatchObject(mine);
    expect(queries.marketingClient.where.OR).toHaveLength(2);
  });
});

describe('marketing analytics rows', () => {
  const prospect = (assignedUserId: string, converted: boolean) => ({
    companyName: 'Acme',
    businessTypeId: 'type-1',
    sourceTypeId: null,
    pipelineStageId: 'stage-1',
    assignedUserId,
    locationLabel: null,
    createdAt: new Date('2026-03-01'),
    client: converted ? { id: 'c1' } : null,
  });
  const results = {
    marketingProspect: [prospect('1', false), prospect('2', true)],
    marketingCrmSettingOption: [{ id: 'type-1', name: 'Retail' }],
    marketingPipelineStage: [{ id: 'stage-1', name: 'Proposal' }],
  };

  it('names stages, settings and reps', async () => {
    const [first, second] = await load(
      'prospects',
      sourceFor([], results).source,
    );

    expect(first).toMatchObject({
      employeeId: '1',
      rep: 'Rep 1',
      pipelineStage: 'Proposal',
      businessType: 'Retail',
      source: 'Not set',
      status: 'Open',
    });
    expect(second.status).toBe('Converted to client');
  });

  it('runs a summary by rep, narrowed to one of them', async () => {
    const rows = await load('prospects', sourceFor([], results).source);
    const block = {
      dataset: 'marketing.prospects',
      pivot: {
        rows: { field: EMPLOYEE_FILTER },
        value: { field: '__count', aggregation: 'count' as const },
      },
      filters: [{ field: EMPLOYEE_FILTER, values: ['2'] }],
    };

    validateBlock(ANALYTICS_DATASETS, block, 'TABLE', () => false);
    const result = runBlock(dataset('prospects'), rows, block, {
      truncated: false,
    }) as PivotResult;

    expect(result.rowLabel).toBe('Rep');
    expect(result.rows).toEqual([{ label: 'Rep 2', values: [], total: 1 }]);
  });

  it('gives a follow-up to whoever holds the client', async () => {
    const { source } = sourceFor([], {
      marketingProspectFollowUp: [
        {
          status: 'PENDING',
          dueAt: new Date('2020-01-01'),
          completedAt: null,
          client: { companyName: 'Acme', assignedUserId: '7' },
          prospect: { companyName: 'Acme', assignedUserId: '3' },
        },
      ],
    });

    const [row] = await load('followUps', source);

    expect(row).toMatchObject({
      employeeId: '7',
      relationship: 'Client',
      timeliness: 'Overdue',
    });
  });

  it('offers every dataset, each by its own kind of person', () => {
    const catalog = describeCatalog(ANALYTICS_DATASETS, () => false);

    expect(catalog.map((d) => [d.key, d.byEmployee, d.personLabel])).toEqual([
      ['marketing.prospects', true, 'Rep'],
      ['marketing.pipeline', true, 'Rep'],
      ['marketing.clients', true, 'Rep'],
      ['marketing.interactions', true, 'Logged by'],
      ['marketing.followUps', true, 'Rep'],
    ]);
  });
});
