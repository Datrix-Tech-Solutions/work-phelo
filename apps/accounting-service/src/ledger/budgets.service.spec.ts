import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { Prisma } from '../../prisma/generated/client';
import { BudgetsService } from './budgets.service';

const actor = { id: 'user-1', tenantId: 'tenant-1' } as unknown as RequestUser;

const salesCc = { id: 'cc-sales', code: 'SAL', name: 'Sales' };
const opsCc = { id: 'cc-ops', code: 'OPS', name: 'Operations' };

const account = (overrides: Record<string, unknown> = {}) => ({
  id: 'acc-expense',
  tenantId: actor.tenantId,
  code: '5100',
  name: 'Salaries',
  category: 'EXPENSE',
  status: 'ACTIVE',
  allowPosting: true,
  _count: { childAccounts: 0 },
  ...overrides,
});
const expenseAccount = account();
const revenueAccount = account({
  id: 'acc-revenue',
  code: '4000',
  name: 'Premium Income',
  category: 'REVENUE',
});

const line = (
  acc: { id: string; code: string; name: string; category: string },
  amount: number,
  costCentre: { id: string; code: string; name: string } | null = null,
) => ({
  id: `line-${acc.id}-${costCentre?.id ?? 'all'}`,
  tenantId: actor.tenantId,
  budgetId: 'budget-1',
  glAccountId: acc.id,
  costCentreId: costCentre?.id ?? null,
  amount: new Prisma.Decimal(amount),
  glAccount: {
    id: acc.id,
    code: acc.code,
    name: acc.name,
    category: acc.category,
  },
  costCentre,
});

const budget = (overrides: Record<string, unknown> = {}) => ({
  id: 'budget-1',
  tenantId: actor.tenantId,
  name: 'FY2026',
  period: 'YEARLY',
  scope: 'BOTH',
  startDate: new Date('2026-01-01T00:00:00.000Z'),
  endDate: new Date('2026-12-31T00:00:00.000Z'),
  currency: 'GHS',
  status: 'DRAFT',
  repeats: false,
  seriesId: null,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  lines: [line(expenseAccount, 1000, salesCc)],
  ...overrides,
});

const setup = () => {
  const prisma = {
    accountingTenantConfig: {
      findUnique: jest.fn().mockResolvedValue({ baseCurrency: 'GHS' }),
    },
    budget: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue(budget()),
      create: jest.fn().mockResolvedValue({ id: 'budget-1' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      delete: jest.fn().mockResolvedValue({}),
    },
    budgetLine: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    // Like the real tables, only return the ids that were asked for.
    gLAccount: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(
            [expenseAccount, revenueAccount].filter((a) =>
              where.id.in.includes(a.id),
            ),
          ),
        ),
    },
    costCentre: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(
            [salesCc, opsCc]
              .filter((c) => where.id.in.includes(c.id))
              .map((c) => ({ ...c, status: 'ACTIVE' })),
          ),
        ),
    },
    journalLine: { groupBy: jest.fn().mockResolvedValue([]) },
    accountingAuditLog: {
      create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  return { prisma, service: new BudgetsService(prisma as never) };
};

const createDto = (overrides: Record<string, unknown> = {}) => ({
  name: 'FY2026',
  period: 'YEARLY' as const,
  startDate: '2026-01-01',
  scope: 'BOTH' as const,
  lines: [
    { accountId: expenseAccount.id, costCentreId: salesCc.id, amount: 1000 },
  ],
  ...overrides,
});

/** The first argument of a mock's n-th call, typed by the caller. */
const callArg = <T>(fn: jest.Mock, call = 0): T =>
  (fn.mock.calls[call] as [T])[0];

describe('BudgetsService', () => {
  describe('create', () => {
    it('stores a draft in the base currency with a derived end date and its lines', async () => {
      const { prisma, service } = setup();

      await service.create(
        actor,
        createDto({
          lines: [
            {
              accountId: expenseAccount.id,
              costCentreId: salesCc.id,
              amount: 1000,
            },
            { accountId: revenueAccount.id, amount: 5000 },
          ],
        }),
      );

      expect(prisma.budget.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: actor.tenantId,
          currency: 'GHS',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: new Date('2026-12-31T00:00:00.000Z'),
        }) as unknown,
      });
      expect(prisma.budgetLine.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            glAccountId: expenseAccount.id,
            costCentreId: salesCc.id,
          }),
          expect.objectContaining({
            glAccountId: revenueAccount.id,
            costCentreId: null,
          }),
        ],
      });
      expect(prisma.accountingAuditLog.create).toHaveBeenCalled();
    });

    it.each([
      [
        'a scope the account category does not fit',
        createDto({
          scope: 'INCOME',
          lines: [{ accountId: expenseAccount.id, amount: 10 }],
        }),
        undefined,
      ],
      ['an account from another tenant', createDto(), { accounts: [] }],
      [
        'a parent (non-posting) account',
        createDto(),
        { accounts: [account({ allowPosting: false })] },
      ],
      [
        'an account with children',
        createDto(),
        { accounts: [account({ _count: { childAccounts: 2 } })] },
      ],
      [
        'an inactive account',
        createDto(),
        { accounts: [account({ status: 'INACTIVE' })] },
      ],
      [
        'an inactive cost centre',
        createDto(),
        { costCentres: [{ ...salesCc, status: 'INACTIVE' }] },
      ],
      ['an unknown cost centre', createDto(), { costCentres: [] }],
      [
        'the same account and cost centre twice',
        createDto({
          lines: [
            {
              accountId: expenseAccount.id,
              costCentreId: salesCc.id,
              amount: 1,
            },
            {
              accountId: expenseAccount.id,
              costCentreId: salesCc.id,
              amount: 2,
            },
          ],
        }),
        undefined,
      ],
      [
        'a company-wide line mixed with a cost-centre split',
        createDto({
          lines: [
            { accountId: expenseAccount.id, amount: 1 },
            {
              accountId: expenseAccount.id,
              costCentreId: salesCc.id,
              amount: 2,
            },
          ],
        }),
        undefined,
      ],
      [
        'an impossible start date',
        createDto({ startDate: '2026-02-31' }),
        undefined,
      ],
    ])(
      'rejects %s',
      async (
        _label,
        dto,
        override?: { accounts?: unknown[]; costCentres?: unknown[] },
      ) => {
        const { prisma, service } = setup();
        if (override?.accounts) {
          prisma.gLAccount.findMany.mockResolvedValue(override.accounts);
        }
        if (override?.costCentres) {
          prisma.costCentre.findMany.mockResolvedValue(override.costCentres);
        }

        await expect(service.create(actor, dto)).rejects.toThrow(
          BadRequestException,
        );
        expect(prisma.budget.create).not.toHaveBeenCalled();
      },
    );

    it('requires accounting configuration', async () => {
      const { prisma, service } = setup();
      prisma.accountingTenantConfig.findUnique.mockResolvedValue(null);

      await expect(service.create(actor, createDto())).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('list', () => {
    it('totals income, expense and net from the lines', async () => {
      const { prisma, service } = setup();
      prisma.budget.findMany.mockResolvedValue([
        budget({
          lines: [
            line(revenueAccount, 5000),
            line(expenseAccount, 1200, salesCc),
            line(expenseAccount, 800, opsCc),
          ],
        }),
      ]);

      const [row] = await service.list(actor.tenantId, {});

      expect(row).toMatchObject({
        incomeBudgeted: 5000,
        expenseBudgeted: 2000,
        netAmount: 3000,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      });
      expect(row).not.toHaveProperty('lines');
    });
  });

  describe('get', () => {
    it('rolls posted activity up per line, by account and cost centre', async () => {
      const { prisma, service } = setup();
      prisma.budget.findFirst.mockResolvedValue(
        budget({
          lines: [
            line(revenueAccount, 5000, salesCc),
            line(expenseAccount, 2000),
            line(
              { ...expenseAccount, id: 'acc-rent', code: '5300', name: 'Rent' },
              300,
              opsCc,
            ),
          ],
        }),
      );
      prisma.journalLine.groupBy.mockResolvedValue([
        {
          glAccountId: revenueAccount.id,
          costCentreId: salesCc.id,
          _sum: {
            baseDebit: new Prisma.Decimal(50),
            baseCredit: new Prisma.Decimal(950),
          },
        },
        {
          glAccountId: expenseAccount.id,
          costCentreId: salesCc.id,
          _sum: {
            baseDebit: new Prisma.Decimal(300),
            baseCredit: new Prisma.Decimal(0),
          },
        },
        {
          glAccountId: expenseAccount.id,
          costCentreId: null,
          _sum: {
            baseDebit: new Prisma.Decimal(150.5),
            baseCredit: new Prisma.Decimal(50),
          },
        },
      ]);

      const detail = await service.get(actor.tenantId, 'budget-1');
      const actualOf = (accountId: string, costCentreId: string | null) =>
        detail.lines.find(
          (l) => l.accountId === accountId && l.costCentreId === costCentreId,
        )?.actual;

      // revenue reads credit − debit, from its own cost centre only
      expect(actualOf(revenueAccount.id, salesCc.id)).toBe(900);
      // a company-wide expense line sums the account across all cost centres
      expect(actualOf(expenseAccount.id, null)).toBe(400.5);
      // no posted activity yet → null, not 0
      expect(actualOf('acc-rent', opsCc.id)).toBeNull();
    });

    it('reads only posted / reversed journals inside the budget window', async () => {
      const { prisma, service } = setup();

      await service.get(actor.tenantId, 'budget-1');

      expect(prisma.journalLine.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: actor.tenantId,
            journalEntry: {
              tenantId: actor.tenantId,
              status: { in: ['POSTED', 'REVERSED'] },
              transactionDate: {
                gte: new Date('2026-01-01T00:00:00.000Z'),
                lt: new Date('2027-01-01T00:00:00.000Z'),
              },
            },
          }) as unknown,
        }),
      );
    });

    it('404s for an unknown budget', async () => {
      const { prisma, service } = setup();
      prisma.budget.findFirst.mockResolvedValue(null);

      await expect(service.get(actor.tenantId, 'nope')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('refuses to edit a closed budget', async () => {
      const { prisma, service } = setup();
      prisma.budget.findFirst.mockResolvedValue(budget({ status: 'CLOSED' }));

      await expect(
        service.update(actor, 'budget-1', { name: 'x' }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.budget.update).not.toHaveBeenCalled();
    });

    it('recalculates the end date and replaces lines only when lines are sent', async () => {
      const { prisma, service } = setup();

      await service.update(actor, 'budget-1', { period: 'QUARTERLY' });
      expect(prisma.budget.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            endDate: new Date('2026-03-31T00:00:00.000Z'),
          }) as unknown,
        }),
      );
      expect(prisma.budgetLine.deleteMany).not.toHaveBeenCalled();

      await service.update(actor, 'budget-1', {
        lines: [{ accountId: expenseAccount.id, amount: 5 }],
      });
      expect(prisma.budgetLine.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.budgetLine.createMany).toHaveBeenCalledTimes(1);
    });

    it('keeps lines on accounts and cost centres that were deactivated after the budget was made', async () => {
      const { prisma, service } = setup();
      prisma.gLAccount.findMany.mockResolvedValue([
        account({ status: 'INACTIVE' }),
      ]);
      prisma.costCentre.findMany.mockResolvedValue([
        { ...salesCc, status: 'INACTIVE' },
      ]);

      await expect(
        service.update(actor, 'budget-1', { name: 'Renamed' }),
      ).resolves.toBeDefined();
    });

    it('does not let an edit add a newly inactive account', async () => {
      const { prisma, service } = setup();
      prisma.gLAccount.findMany.mockResolvedValue([
        revenueAccount,
        account({ id: 'acc-new', code: '5900', status: 'INACTIVE' }),
      ]);

      await expect(
        service.update(actor, 'budget-1', {
          lines: [
            { accountId: revenueAccount.id, amount: 1 },
            { accountId: 'acc-new', amount: 1 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('lifecycle', () => {
    it('activates a draft and closes an active budget', async () => {
      const { prisma, service } = setup();

      await service.activate(actor, 'budget-1');
      expect(prisma.budget.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { id: 'budget-1', tenantId: actor.tenantId, status: 'DRAFT' },
          data: expect.objectContaining({ status: 'ACTIVE' }) as unknown,
        }),
      );

      prisma.budget.findFirst.mockResolvedValue(budget({ status: 'ACTIVE' }));
      await service.close(actor, 'budget-1');
      expect(prisma.budget.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'CLOSED' }) as unknown,
        }),
      );
    });

    it('rejects transitions from the wrong status', async () => {
      const { prisma, service } = setup();

      await expect(service.close(actor, 'budget-1')).rejects.toThrow(
        ConflictException,
      );
      prisma.budget.findFirst.mockResolvedValue(budget({ status: 'ACTIVE' }));
      await expect(service.activate(actor, 'budget-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('loses cleanly when another request already changed the status', async () => {
      const { prisma, service } = setup();
      prisma.budget.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.activate(actor, 'budget-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('deletes only drafts', async () => {
      const { prisma, service } = setup();

      await service.remove(actor, 'budget-1');
      expect(prisma.budget.delete).toHaveBeenCalledTimes(1);

      prisma.budget.findFirst.mockResolvedValue(budget({ status: 'ACTIVE' }));
      await expect(service.remove(actor, 'budget-1')).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.budget.delete).toHaveBeenCalledTimes(1);
    });
  });
  describe('repeating budgets', () => {
    const monthly = (id: string, start: string, end: string, extra = {}) =>
      budget({
        id,
        period: 'MONTHLY',
        startDate: new Date(`${start}T00:00:00.000Z`),
        endDate: new Date(`${end}T00:00:00.000Z`),
        repeats: true,
        seriesId: 'series-1',
        ...extra,
      });
    const nov = () => monthly('nov', '2026-11-01', '2026-11-30');
    const p2002 = () =>
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      });

    describe('create / update', () => {
      it('starts a series on the budget itself when it repeats', async () => {
        const { prisma, service } = setup();
        await service.create(actor, createDto({ repeats: true }));
        const { data } = callArg<{ data: { id: string; seriesId: string } }>(
          prisma.budget.create,
        );
        expect(data).toMatchObject({ repeats: true });
        expect(data.seriesId).toBe(data.id);
      });

      it('keeps a one-off budget out of any series', async () => {
        const { prisma, service } = setup();
        await service.create(actor, createDto());
        expect(callArg(prisma.budget.create)).toMatchObject({
          data: { repeats: false, seriesId: null },
        });
      });

      it('turning repeat on for an existing budget makes it the series start', async () => {
        const { prisma, service } = setup();
        await service.update(actor, 'budget-1', { repeats: true });
        expect(callArg(prisma.budget.update)).toMatchObject({
          data: { repeats: true, seriesId: 'budget-1' },
        });
      });

      it('applies the repeat switch to the whole series', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(nov());
        await service.update(actor, 'nov', { repeats: false });
        expect(prisma.budget.updateMany).toHaveBeenCalledWith({
          where: { tenantId: actor.tenantId, seriesId: 'series-1' },
          data: { repeats: false },
        });
      });

      it('blocks changing period or start date once a series has several periods', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(nov());
        prisma.budget.count.mockResolvedValue(2);
        await expect(
          service.update(actor, 'nov', { period: 'QUARTERLY' }),
        ).rejects.toThrow(ConflictException);
        await expect(
          service.update(actor, 'nov', { startDate: '2026-11-02' }),
        ).rejects.toThrow(ConflictException);
        expect(prisma.budget.update).not.toHaveBeenCalled();
      });

      it('allows editing the period of a series that has only one period', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(nov());
        prisma.budget.count.mockResolvedValue(1);
        await service.update(actor, 'nov', { period: 'QUARTERLY' });
        expect(prisma.budget.update).toHaveBeenCalled();
      });
    });

    describe('delete', () => {
      it('stops the series when its newest period is deleted', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst
          .mockResolvedValueOnce(nov())
          .mockResolvedValueOnce(null);
        await service.remove(actor, 'nov');
        expect(prisma.budget.updateMany).toHaveBeenCalledWith({
          where: { tenantId: actor.tenantId, seriesId: 'series-1' },
          data: { repeats: false },
        });
      });

      it('leaves the series repeating when an older period is deleted', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst
          .mockResolvedValueOnce(nov())
          .mockResolvedValueOnce(monthly('dec', '2026-12-01', '2026-12-31'));
        await service.remove(actor, 'nov');
        expect(prisma.budget.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('list', () => {
      it('shows one row per series: the latest period that has started', async () => {
        const { prisma, service } = setup();
        prisma.budget.findMany.mockResolvedValue([
          monthly('dec', '2026-12-01', '2026-12-31'),
          nov(),
          monthly('oct', '2026-10-01', '2026-10-31'),
          budget({ id: 'one-off' }),
        ]);
        const rows = await service.list(
          actor.tenantId,
          {},
          new Date('2026-11-25T00:00:00.000Z'),
        );
        expect(rows.map((r) => r.id).sort()).toEqual(['nov', 'one-off']);
      });

      it('falls back to the first period when none has started', async () => {
        const { prisma, service } = setup();
        prisma.budget.findMany.mockResolvedValue([
          monthly('dec', '2026-12-01', '2026-12-31'),
          nov(),
        ]);
        const rows = await service.list(
          actor.tenantId,
          {},
          new Date('2026-01-01T00:00:00.000Z'),
        );
        expect(rows.map((r) => r.id)).toEqual(['nov']);
      });

      it('applies the status filter to the current period', async () => {
        const { prisma, service } = setup();
        prisma.budget.findMany.mockResolvedValue([
          monthly('dec', '2026-12-01', '2026-12-31', { status: 'DRAFT' }),
          nov(),
        ]);
        const today = new Date('2026-12-15T00:00:00.000Z');
        expect(
          await service.list(actor.tenantId, { status: 'CLOSED' }, today),
        ).toEqual([]);
        expect(
          (await service.list(actor.tenantId, { status: 'DRAFT' }, today)).map(
            (r) => r.id,
          ),
        ).toEqual(['dec']);
      });
    });

    describe('get', () => {
      it("reads the previous period's actuals for this budget's lines", async () => {
        const { prisma, service } = setup();
        const dec = monthly('dec', '2026-12-01', '2026-12-31', {
          lines: [line(expenseAccount, 1000, salesCc)],
        });
        prisma.budget.findFirst
          .mockResolvedValueOnce(dec)
          .mockResolvedValueOnce(nov());
        // The previous window is read first, then the current one.
        prisma.journalLine.groupBy
          .mockResolvedValueOnce([
            {
              glAccountId: expenseAccount.id,
              costCentreId: salesCc.id,
              _sum: { baseDebit: new Prisma.Decimal(700), baseCredit: null },
            },
          ])
          .mockResolvedValueOnce([
            {
              glAccountId: expenseAccount.id,
              costCentreId: salesCc.id,
              _sum: { baseDebit: new Prisma.Decimal(900), baseCredit: null },
            },
          ]);

        const detail = await service.get(actor.tenantId, 'dec');

        expect(detail.lines[0]).toMatchObject({
          actual: 900,
          previousActual: 700,
        });
        const previousWindow = callArg<{
          where: { journalEntry: { transactionDate: { gte: Date } } };
        }>(prisma.journalLine.groupBy, 0);
        expect(previousWindow.where.journalEntry.transactionDate.gte).toEqual(
          new Date('2026-11-01T00:00:00.000Z'),
        );
      });

      it('has no previous actual for a one-off budget', async () => {
        const { service } = setup();
        const detail = await service.get(actor.tenantId, 'budget-1');
        expect(detail.lines[0].previousActual).toBeNull();
      });
    });

    describe('history', () => {
      it('totals budgeted and actual per period, newest first', async () => {
        const { prisma, service } = setup();
        const dec = monthly('dec', '2026-12-01', '2026-12-31', {
          lines: [line(revenueAccount, 5000), line(expenseAccount, 1000)],
        });
        prisma.budget.findFirst.mockResolvedValue(dec);
        prisma.budget.findMany.mockResolvedValue([dec, nov()]);
        prisma.journalLine.groupBy.mockResolvedValue([
          {
            glAccountId: revenueAccount.id,
            costCentreId: null,
            _sum: { baseDebit: null, baseCredit: new Prisma.Decimal(4200) },
          },
        ]);

        const rows = await service.history(actor.tenantId, 'dec');

        expect(rows.map((r) => r.id)).toEqual(['dec', 'nov']);
        expect(rows[0]).toMatchObject({
          status: 'DRAFT',
          incomeBudgeted: 5000,
          incomeActual: 4200,
          expenseBudgeted: 1000,
          expenseActual: 0,
        });
        expect(callArg(prisma.budget.findMany)).toMatchObject({ take: 24 });
      });

      it('returns just the budget when it is not part of a series', async () => {
        const { prisma, service } = setup();
        const rows = await service.history(actor.tenantId, 'budget-1');
        expect(rows).toHaveLength(1);
        expect(prisma.budget.findMany).not.toHaveBeenCalled();
      });
    });

    describe('comparison', () => {
      const dec = () =>
        monthly('dec', '2026-12-01', '2026-12-31', {
          lines: [
            line(expenseAccount, 1200, salesCc),
            line(revenueAccount, 9000),
          ],
        });
      const novWithRent = () =>
        monthly('nov', '2026-11-01', '2026-11-30', {
          lines: [line(expenseAccount, 1000, salesCc)],
        });

      it('lines the periods up oldest first, with null cells where a line was not budgeted', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(dec());
        prisma.budget.findMany.mockResolvedValue([dec(), novWithRent()]);
        prisma.journalLine.groupBy
          .mockResolvedValueOnce([
            {
              glAccountId: expenseAccount.id,
              costCentreId: salesCc.id,
              _sum: { baseDebit: new Prisma.Decimal(950), baseCredit: null },
            },
          ])
          .mockResolvedValueOnce([]);

        const report = await service.comparison(actor.tenantId, 'dec', 2);

        expect(report.periods.map((p) => p.id)).toEqual(['nov', 'dec']);
        expect(report.rows.map((r) => r.accountCode)).toEqual(['4000', '5100']);
        const [revenue, expense] = report.rows;
        expect(revenue.cells).toEqual([null, { budgeted: 9000, actual: null }]);
        expect(expense.cells).toEqual([
          { budgeted: 1000, actual: 950 },
          { budgeted: 1200, actual: null },
        ]);
      });

      it('asks only for periods up to the requested one, bounded by the count', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(dec());
        prisma.budget.findMany.mockResolvedValue([dec()]);
        await service.comparison(actor.tenantId, 'dec', 3);
        expect(callArg(prisma.budget.findMany)).toMatchObject({
          where: {
            tenantId: actor.tenantId,
            seriesId: 'series-1',
            startDate: { lte: new Date('2026-12-01T00:00:00.000Z') },
          },
          take: 3,
        });
      });

      it('defaults to six periods', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(dec());
        prisma.budget.findMany.mockResolvedValue([dec()]);
        await service.comparison(actor.tenantId, 'dec');
        expect(callArg(prisma.budget.findMany)).toMatchObject({ take: 6 });
      });

      it('returns a one-off budget as a single period', async () => {
        const { prisma, service } = setup();
        const report = await service.comparison(actor.tenantId, 'budget-1');
        expect(report.periods).toHaveLength(1);
        expect(prisma.budget.findMany).not.toHaveBeenCalled();
      });

      it('404s for an unknown budget', async () => {
        const { prisma, service } = setup();
        prisma.budget.findFirst.mockResolvedValue(null);
        await expect(
          service.comparison(actor.tenantId, 'missing'),
        ).rejects.toThrow(NotFoundException);
      });
    });

    describe('rolloverDue', () => {
      const run = (
        today: string,
        latest = nov(),
        prismaTweaks?: (p: ReturnType<typeof setup>['prisma']) => void,
      ) => {
        const ctx = setup();
        ctx.prisma.budget.findMany.mockResolvedValue([latest]);
        let n = 0;
        ctx.prisma.budget.create.mockImplementation(() =>
          Promise.resolve({ id: `new-${++n}` }),
        );
        prismaTweaks?.(ctx.prisma);
        return {
          ...ctx,
          result: ctx.service.rolloverDue(new Date(`${today}T00:00:00.000Z`)),
        };
      };

      it('creates a contiguous draft with the same lines a week before the new period', async () => {
        const { prisma, result } = run('2026-11-24');
        expect(await result).toEqual({ created: 1, failed: 0 });

        const { data } = callArg<{ data: Record<string, unknown> }>(
          prisma.budget.create,
        );
        expect(data).toMatchObject({
          name: 'FY2026',
          period: 'MONTHLY',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          endDate: new Date('2026-12-31T00:00:00.000Z'),
          repeats: true,
          seriesId: 'series-1',
          currency: 'GHS',
        });
        expect(data).not.toHaveProperty('status');
        const { data: lines } = callArg<{ data: unknown[] }>(
          prisma.budgetLine.createMany,
        );
        expect(lines).toEqual([
          expect.objectContaining({
            budgetId: 'new-1',
            glAccountId: expenseAccount.id,
            costCentreId: salesCc.id,
          }),
        ]);
        expect(callArg(prisma.accountingAuditLog.create)).toMatchObject({
          data: { action: 'BUDGET_AUTO_CREATED' },
        });
      });

      it('waits until the new period is within seven days', async () => {
        const { prisma, result } = run('2026-11-23');
        expect(await result).toEqual({ created: 0, failed: 0 });
        expect(prisma.budget.create).not.toHaveBeenCalled();
      });

      it('catches up on periods missed while the service was down', async () => {
        const { prisma, result } = run('2027-01-10');
        expect(await result).toEqual({ created: 2, failed: 0 });
        const starts = prisma.budget.create.mock.calls.map(
          (c: unknown[]) =>
            (c[0] as { data: { startDate: Date } }).data.startDate,
        );
        expect(starts).toEqual([
          new Date('2026-12-01T00:00:00.000Z'),
          new Date('2027-01-01T00:00:00.000Z'),
        ]);
      });

      it('creates at most twelve periods per series in one run', async () => {
        const { prisma, result } = run('2030-01-01');
        expect(await result).toEqual({ created: 12, failed: 0 });
        expect(prisma.budget.create).toHaveBeenCalledTimes(12);
      });

      it('is a no-op when another run already created the period', async () => {
        const { prisma, result } = run('2026-11-24', nov(), (p) =>
          p.budget.create.mockRejectedValue(p2002()),
        );
        expect(await result).toEqual({ created: 0, failed: 0 });
        expect(prisma.accountingAuditLog.create).not.toHaveBeenCalled();
      });

      it('skips tenants without accounting configuration', async () => {
        const { prisma, result } = run('2026-11-24', nov(), (p) =>
          p.accountingTenantConfig.findUnique.mockResolvedValue(null),
        );
        expect(await result).toEqual({ created: 0, failed: 0 });
        expect(prisma.budget.create).not.toHaveBeenCalled();
      });

      it('counts a failing series without stopping the others', async () => {
        const ctx = setup();
        const other = monthly('other-nov', '2026-11-01', '2026-11-30', {
          seriesId: 'series-2',
        });
        ctx.prisma.budget.findMany.mockResolvedValue([nov(), other]);
        ctx.prisma.budget.create
          .mockRejectedValueOnce(new Error('db down'))
          .mockResolvedValueOnce({ id: 'new-1' });
        const result = await ctx.service.rolloverDue(
          new Date('2026-11-24T00:00:00.000Z'),
        );
        expect(result).toEqual({ created: 1, failed: 1 });
      });

      it('only looks at repeating series', async () => {
        const { prisma, result } = run('2026-11-24');
        await result;
        expect(callArg(prisma.budget.findMany)).toMatchObject({
          where: { repeats: true, seriesId: { not: null } },
        });
      });
    });
  });
});
