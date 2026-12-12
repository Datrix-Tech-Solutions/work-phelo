import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../../prisma/prisma.service';
import { AnalyticsService } from './analytics.service';

const userWith = (permissions: string[], role = 'EMPLOYEE') =>
  ({ id: 'u1', tenantId: 't1', role, permissions }) as unknown as RequestUser;

const keys = (service: AnalyticsService, user: RequestUser) =>
  service.getCatalog(user).datasets.map((d) => d.key);

describe('accounting analytics', () => {
  const prisma = {
    journalLine: { findMany: jest.fn() },
    accountingReceivableDocument: { findMany: jest.fn() },
  };
  const service = new AnalyticsService(prisma as unknown as PrismaService);
  beforeEach(() => jest.clearAllMocks());

  it('offers only the datasets of areas the person can view', () => {
    expect(keys(service, userWith([]))).toEqual([]);
    expect(keys(service, userWith(['accounting.receivables:VIEW']))).toEqual([
      'accounting.receivables',
    ]);
    expect(keys(service, userWith([], 'TENANT_ADMIN'))).toEqual([
      'accounting.ledger',
      'accounting.receivables',
      'accounting.payables',
      'accounting.cashbook',
    ]);
  });

  it('refuses to run a dataset the person cannot view', async () => {
    await expect(
      service.run(userWith(['accounting.receivables:VIEW']), {
        type: 'table',
        block: { dataset: 'accounting.ledger', columns: ['account'] },
      } as never),
    ).rejects.toThrow();
    expect(prisma.journalLine.findMany).not.toHaveBeenCalled();
  });

  it('reads posted and reversed journals of the tenant, and totals a ledger chart', async () => {
    prisma.journalLine.findMany.mockResolvedValue([
      line('1000 Cash', 100, 0),
      line('1000 Cash', 0, 40),
      line('4000 Sales', 0, 60),
    ]);
    const result = await service.run(userWith([], 'TENANT_ADMIN'), {
      type: 'chart',
      block: {
        dataset: 'accounting.ledger',
        chartType: 'BAR',
        groupBy: { field: 'account' },
        measures: [{ field: 'net', aggregation: 'sum' }],
      },
    } as never);
    const where = (
      prisma.journalLine.findMany.mock.calls[0] as [
        { where: { tenantId: string; journalEntry: { status: object } } },
      ]
    )[0].where;
    expect(where.tenantId).toBe('t1');
    expect(where.journalEntry.status).toEqual({
      in: ['POSTED', 'REVERSED'],
    });
    expect(JSON.stringify(result)).toContain('60');
  });
});

function line(account: string, debit: number, credit: number) {
  const [code, ...name] = account.split(' ');
  return {
    description: null,
    baseDebit: debit,
    baseCredit: credit,
    costCentre: null,
    glAccount: {
      code,
      name: name.join(' '),
      category: 'ASSET',
      classification: null,
      accountGroup: null,
    },
    journalEntry: {
      journalNumber: 'STN-1',
      entryType: 'STANDARD',
      status: 'POSTED',
      transactionDate: new Date('2026-01-05'),
      description: 'x',
      sourceModule: null,
      fiscalPeriod: { name: 'Jan 2026' },
    },
  };
}
