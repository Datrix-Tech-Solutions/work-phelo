import {
  GLAccountCategory,
  JournalStatus,
  NormalBalance,
  Prisma,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  const tenantId = 'tenant-1';
  const assetAccount = {
    id: 'asset-account',
    tenantId,
    code: '1100',
    name: 'Cash',
    category: GLAccountCategory.ASSET,
    normalBalance: NormalBalance.DEBIT,
  };
  const liabilityAccount = {
    id: 'liability-account',
    tenantId,
    code: '2100',
    name: 'Premium Clearing',
    category: GLAccountCategory.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
  };
  const equityAccount = {
    id: 'equity-account',
    tenantId,
    code: '3100',
    name: 'Owner Equity',
    category: GLAccountCategory.EQUITY,
    normalBalance: NormalBalance.CREDIT,
  };
  const revenueAccount = {
    id: 'revenue-account',
    tenantId,
    code: '4100',
    name: 'Premium Income',
    category: GLAccountCategory.REVENUE,
    normalBalance: NormalBalance.CREDIT,
  };
  const expenseAccount = {
    id: 'expense-account',
    tenantId,
    code: '5100',
    name: 'Claims Expense',
    category: GLAccountCategory.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
  };

  type TestAccount = {
    id: string;
    tenantId: string;
    code: string;
    name: string;
    category: GLAccountCategory;
    normalBalance: NormalBalance;
  };

  function reportLine(
    account: TestAccount,
    debit: number,
    credit: number,
    options: Partial<{
      id: string;
      entryId: string;
      date: string;
      status: JournalStatus;
      fiscalPeriodId: string;
      costCentreId: string | null;
      subledgerAccountId: string | null;
    }> = {},
  ) {
    const date = new Date(options.date ?? '2026-07-10T00:00:00.000Z');
    return {
      id: options.id ?? `${account.id}-${debit}-${credit}`,
      tenantId,
      journalEntryId: options.entryId ?? 'journal-1',
      lineNumber: 1,
      glAccountId: account.id,
      subledgerAccountId: options.subledgerAccountId ?? null,
      costCentreId: options.costCentreId ?? null,
      description: `${account.name} line`,
      transactionDebit: new Prisma.Decimal(debit),
      transactionCredit: new Prisma.Decimal(credit),
      baseDebit: new Prisma.Decimal(debit),
      baseCredit: new Prisma.Decimal(credit),
      createdAt: new Date(),
      updatedAt: new Date(),
      glAccount: account,
      subledgerAccount: null,
      costCentre: null,
      journalEntry: {
        id: options.entryId ?? 'journal-1',
        journalNumber: 'JE-001',
        status: options.status ?? JournalStatus.POSTED,
        transactionDate: date,
        postingDate: date,
        description: 'Posted journal',
        reference: 'REF-001',
        transactionCurrency: 'GHS',
        sourceModule: 'REINSURANCE',
        sourceRecordId: 'note-1',
      },
    };
  }

  type FindManyCall = {
    where: {
      tenantId: string;
      glAccountId?: string;
      costCentreId?: string;
      subledgerAccountId?: string;
      journalEntry: {
        tenantId: string;
        transactionCurrency?: string;
      };
    };
  };

  function setup(lines: unknown[] = [], accounts: unknown[] = []) {
    const prisma = {
      journalLine: {
        findMany: jest.fn().mockResolvedValue(lines),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      gLAccount: {
        findMany: jest.fn().mockResolvedValue(accounts),
      },
      accountingCashAccount: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      fiscalPeriod: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'period-1',
          tenantId,
          startDate: new Date('2026-07-01T00:00:00.000Z'),
          endDate: new Date('2026-07-31T23:59:59.999Z'),
        }),
      },
    };
    return {
      prisma,
      service: new ReportsService(prisma as unknown as PrismaService),
    };
  }

  it('calculates general ledger opening and closing balances', async () => {
    const openingLine = reportLine(assetAccount, 100, 0, {
      date: '2026-06-30T00:00:00.000Z',
    });
    const periodLine = reportLine(assetAccount, 50, 20);
    const { prisma, service } = setup();
    prisma.journalLine.findMany
      .mockResolvedValueOnce([periodLine])
      .mockResolvedValueOnce([openingLine]);

    const result = await service.generalLedger(tenantId, {
      accountId: assetAccount.id,
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
    });

    expect(result.openingBalance).toBe('100.00');
    expect(result.totalDebit).toBe('50.00');
    expect(result.totalCredit).toBe('20.00');
    expect(result.closingBalance).toBe('130.00');
    expect(result.lines[0]).toMatchObject({
      journalNumber: 'JE-001',
      runningBalance: '130.00',
      sourceModule: 'REINSURANCE',
    });
  });

  it('produces a balanced trial balance grouped by account category', async () => {
    const lines = [
      reportLine(assetAccount, 100, 0),
      reportLine(revenueAccount, 0, 100),
    ];
    const { service } = setup(lines, [assetAccount, revenueAccount]);

    const result = await service.trialBalance(tenantId, {
      asOfDate: '2026-07-31',
    });

    expect(result.accounts.ASSET[0]).toMatchObject({
      debitBalance: '100.00',
      creditBalance: '0.00',
    });
    expect(result.accounts.REVENUE[0]).toMatchObject({
      debitBalance: '0.00',
      creditBalance: '100.00',
    });
    expect(result.totalDebit).toBe('100.00');
    expect(result.totalCredit).toBe('100.00');
    expect(result.imbalanceAmount).toBe('0.00');
  });

  it('calculates income statement revenue less expenses', async () => {
    const { service } = setup([
      reportLine(revenueAccount, 0, 300),
      reportLine(expenseAccount, 125, 0),
    ]);

    const result = await service.incomeStatement(tenantId, {
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
    });

    expect(result.totalRevenue).toBe('300.00');
    expect(result.totalExpenses).toBe('125.00');
    expect(result.netProfitOrLoss).toBe('175.00');
  });

  it('calculates balance sheet assets against liabilities and equity', async () => {
    const { service } = setup([
      reportLine(assetAccount, 500, 0),
      reportLine(liabilityAccount, 0, 200),
      reportLine(equityAccount, 0, 300),
    ]);

    const result = await service.balanceSheet(tenantId, {
      asOfDate: '2026-07-31',
    });

    expect(result.totalAssets).toBe('500.00');
    expect(result.totalLiabilities).toBe('200.00');
    expect(result.totalEquity).toBe('300.00');
    expect(result.imbalanceAmount).toBe('0.00');
  });

  it('nests an account with a classification but no group under an id-less stand-in group', async () => {
    const classification = {
      id: 'classification-1',
      code: '4100',
      name: 'Operating Revenue',
      category: GLAccountCategory.REVENUE,
    };
    const directRevenue = { ...revenueAccount, classification };
    const groupedRevenue = {
      ...revenueAccount,
      id: 'grouped-revenue',
      code: '4110',
      name: 'Commission Income',
      classification,
      accountGroup: {
        id: 'group-1',
        code: '4110',
        name: 'Commissions',
        classification,
      },
    };
    const { service } = setup([
      reportLine(directRevenue, 0, 300),
      reportLine(groupedRevenue, 0, 50),
    ]);

    const result = await service.incomeStatement(tenantId, {
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
    });

    // Both accounts count toward the statement total.
    expect(result.totalRevenue).toBe('350.00');
    const revenue = result.hierarchy.find(
      (entry) => entry.category === GLAccountCategory.REVENUE,
    );
    expect(revenue?.classifications).toHaveLength(1);
    const groups = revenue?.classifications[0].groups ?? [];
    const standIn = groups.find((group) => group.id === null);
    expect(standIn).toMatchObject({ code: '4100', name: 'Operating Revenue' });
    expect(standIn?.accounts.map((row) => row.account.id)).toEqual([
      'revenue-account',
    ]);
    expect(
      groups.find((group) => group.id === 'group-1')?.accounts,
    ).toHaveLength(1);
  });

  it('flags accounts with no classification and no group as unclassified', async () => {
    const { service } = setup([reportLine(revenueAccount, 0, 300)]);

    const result = await service.incomeStatement(tenantId, {
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
    });

    const revenue = result.hierarchy.find(
      (entry) => entry.category === GLAccountCategory.REVENUE,
    );
    expect(revenue?.classifications[0]).toMatchObject({
      id: null,
      code: 'UNCLASSIFIED',
    });
    expect(result.totalRevenue).toBe('300.00');
  });

  it('lets reversal journals offset reversed originals naturally', async () => {
    const { service } = setup([
      reportLine(assetAccount, 100, 0, { status: JournalStatus.REVERSED }),
      reportLine(assetAccount, 0, 100, { status: JournalStatus.POSTED }),
    ]);

    const result = await service.generalLedger(tenantId, {
      accountId: assetAccount.id,
    });

    expect(result.totalDebit).toBe('100.00');
    expect(result.totalCredit).toBe('100.00');
    expect(result.closingBalance).toBe('0.00');
  });

  it('scopes report line queries by tenant and date filters', async () => {
    const { prisma, service } = setup([]);

    await service.generalLedger(tenantId, {
      accountId: assetAccount.id,
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
      costCentreId: '90efba6b-e238-4703-8ce8-3b4d27c347ba',
      subledgerId: '9c16ad19-5cf0-42cc-8a61-8ec7b6de2842',
      currency: 'GHS',
    });

    expect(prisma.journalLine.findMany).toHaveBeenCalled();
    const findManyMock = prisma.journalLine.findMany as jest.Mock<
      Promise<unknown[]>,
      [FindManyCall]
    >;
    const firstCall = findManyMock.mock.calls[0]?.[0];
    expect(firstCall?.where).toMatchObject({
      tenantId,
      glAccountId: assetAccount.id,
      costCentreId: '90efba6b-e238-4703-8ce8-3b4d27c347ba',
      subledgerAccountId: '9c16ad19-5cf0-42cc-8a61-8ec7b6de2842',
      journalEntry: {
        tenantId,
        transactionCurrency: 'GHS',
      },
    });
  });

  describe('incomeSeries', () => {
    it('totals revenue and expenses for each range with the Income Statement rules', async () => {
      const { prisma, service } = setup([], [revenueAccount, expenseAccount]);
      prisma.gLAccount.findMany.mockResolvedValue([
        { id: revenueAccount.id, category: GLAccountCategory.REVENUE },
        { id: expenseAccount.id, category: GLAccountCategory.EXPENSE },
      ]);
      const sum = (debit: number, credit: number) => ({
        baseDebit: new Prisma.Decimal(debit),
        baseCredit: new Prisma.Decimal(credit),
      });
      prisma.journalLine.groupBy
        .mockResolvedValueOnce([
          // revenue is credit less debit: 1000 - 50
          { glAccountId: revenueAccount.id, _sum: sum(50, 1000) },
          // expenses are debit less credit: 400 - 100
          { glAccountId: expenseAccount.id, _sum: sum(400, 100) },
        ])
        .mockResolvedValueOnce([]);

      const result = await service.incomeSeries(tenantId, {
        ranges: '2026-07-01:2026-07-31,2026-08-01:2026-08-31',
      });

      expect(result).toEqual([
        {
          fromDate: '2026-07-01',
          toDate: '2026-07-31',
          totalRevenue: '950.00',
          totalExpenses: '300.00',
        },
        {
          fromDate: '2026-08-01',
          toDate: '2026-08-31',
          totalRevenue: '0.00',
          totalExpenses: '0.00',
        },
      ]);
    });

    it('only counts posted and reversed journals for this tenant', async () => {
      const { prisma, service } = setup();
      prisma.journalLine.groupBy.mockResolvedValue([]);

      await service.incomeSeries(tenantId, { ranges: '2026-07-01:2026-07-31' });

      const call = prisma.journalLine.groupBy.mock.calls[0] as [
        {
          where: {
            tenantId: string;
            journalEntry: { tenantId: string; status: { in: JournalStatus[] } };
          };
        },
      ];
      expect(call[0].where.tenantId).toBe(tenantId);
      expect(call[0].where.journalEntry.tenantId).toBe(tenantId);
      expect(call[0].where.journalEntry.status.in).toEqual([
        JournalStatus.POSTED,
        JournalStatus.REVERSED,
      ]);
    });

    it('rejects a range that ends before it starts', async () => {
      const { service } = setup();

      await expect(
        service.incomeSeries(tenantId, { ranges: '2026-08-01:2026-07-01' }),
      ).rejects.toThrow('ends before it starts');
    });
  });

  describe('cashFlowSeries', () => {
    it('rejects a range that ends before it starts', async () => {
      const { service } = setup();

      await expect(
        service.cashFlowSeries(tenantId, { ranges: '2026-08-01:2026-07-01' }),
      ).rejects.toThrow('ends before it starts');
    });

    it('returns the section totals for each range', async () => {
      const { prisma, service } = setup();
      prisma.journalLine.findMany.mockResolvedValue([]);

      const result = await service.cashFlowSeries(tenantId, {
        ranges: '2026-07-01:2026-07-31,2026-08-01:2026-08-31',
      });

      expect(result).toEqual([
        expect.objectContaining({
          fromDate: '2026-07-01',
          toDate: '2026-07-31',
          operating: '0.00',
          investing: '0.00',
          financing: '0.00',
          netChangeInCash: '0.00',
        }),
        expect.objectContaining({
          fromDate: '2026-08-01',
          toDate: '2026-08-31',
        }),
      ]);
    });
  });

  describe('cashFlowStatement', () => {
    const cashAccount = {
      id: 'cash-account',
      tenantId,
      code: '1000',
      name: 'Ecobank',
      category: GLAccountCategory.ASSET,
      normalBalance: NormalBalance.DEBIT,
    };

    function setupCashFlow(
      periodLines: unknown[],
      openingCashLines: unknown[] = [],
    ) {
      const { prisma, service } = setup();
      prisma.journalLine.findMany
        .mockResolvedValueOnce(periodLines)
        .mockResolvedValueOnce(openingCashLines);
      return { prisma, service };
    }

    it('requires fromDate and toDate (or a fiscal period)', async () => {
      const { service } = setupCashFlow([]);

      await expect(service.cashFlowStatement(tenantId, {})).rejects.toThrow(
        'fromDate and toDate are required',
      );
    });

    it('starts from Net Income and defaults untagged asset/liability accounts to Operating', async () => {
      const { service } = setupCashFlow([
        reportLine(revenueAccount, 0, 300),
        reportLine(expenseAccount, 125, 0),
        // A receivable increasing by 50 (an asset growing) is a use of cash.
        reportLine(assetAccount, 50, 0),
        // A payable increasing by 20 (a liability growing) is a source of cash.
        reportLine(liabilityAccount, 0, 20),
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.netIncome).toBe('175.00');
      expect(result.operatingActivities.adjustments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            account: expect.objectContaining({
              id: assetAccount.id,
            }) as unknown,
            amount: '-50.00',
          }),
          expect.objectContaining({
            account: expect.objectContaining({
              id: liabilityAccount.id,
            }) as unknown,
            amount: '20.00',
          }),
        ]),
      );
      // 175 net income - 50 (receivable growth) + 20 (payable growth)
      expect(result.operatingActivities.total).toBe('145.00');
      expect(result.investingActivities.lines).toEqual([]);
      expect(result.financingActivities.lines).toEqual([]);
      expect(result.openingCash).toBe('0.00');
      expect(result.closingCash).toBe('0.00');
    });

    it('excludes Cash & Bank accounts from every activity and uses them for opening/closing cash', async () => {
      const { prisma, service } = setupCashFlow(
        [reportLine(cashAccount, 500, 0), reportLine(revenueAccount, 0, 500)],
        [
          reportLine(cashAccount, 1000, 0, {
            date: '2026-06-15T00:00:00.000Z',
          }),
        ],
      );
      prisma.accountingCashAccount.findMany.mockResolvedValue([
        { glAccountId: cashAccount.id },
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      const allLines = [
        ...result.operatingActivities.adjustments,
        ...result.investingActivities.lines,
        ...result.financingActivities.lines,
      ];
      expect(allLines.some((line) => line.account.id === cashAccount.id)).toBe(
        false,
      );
      expect(result.openingCash).toBe('1000.00');
      expect(result.closingCash).toBe('1500.00');
      expect(result.netChangeInCash).toBe('500.00');
    });

    it('moves a directly tagged account to Investing instead of Operating', async () => {
      const equipment = {
        ...assetAccount,
        id: 'equipment',
        code: '1210',
        name: 'Office Equipment',
        cashFlowCategory: 'INVESTING',
      };
      const { service } = setupCashFlow([reportLine(equipment, 5000, 0)]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.adjustments).toEqual([]);
      expect(result.investingActivities.lines).toEqual([
        expect.objectContaining({ amount: '-5000.00' }),
      ]);
      expect(result.investingActivities.total).toBe('-5000.00');
    });

    it("inherits the tag from the account's group when the account itself isn't tagged", async () => {
      const loan = {
        ...liabilityAccount,
        id: 'loan',
        code: '2200',
        name: 'Bank Loan',
        accountGroup: {
          id: 'group-1',
          code: '2200',
          name: 'Loans',
          cashFlowCategory: 'FINANCING',
          classification: { cashFlowCategory: null },
        },
      };
      const { service } = setupCashFlow([reportLine(loan, 0, 10000)]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.financingActivities.lines).toEqual([
        expect.objectContaining({ amount: '10000.00' }),
      ]);
    });

    it('falls back to the classification tag when neither the account nor its group is tagged', async () => {
      const investment = {
        ...assetAccount,
        id: 'investment',
        code: '1300',
        name: 'Short-term Investment',
        classification: { cashFlowCategory: 'INVESTING' },
      };
      const { service } = setupCashFlow([reportLine(investment, 2000, 0)]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.investingActivities.lines).toEqual([
        expect.objectContaining({ amount: '-2000.00' }),
      ]);
    });

    it('backs a tagged revenue account out of Operating and shows it under Investing', async () => {
      const gainOnDisposal = {
        ...revenueAccount,
        id: 'gain-on-disposal',
        code: '4900',
        name: 'Gain on Sale of Equipment',
        cashFlowCategory: 'INVESTING',
      };
      const { service } = setupCashFlow([
        reportLine(revenueAccount, 0, 300),
        reportLine(gainOnDisposal, 0, 40),
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      // Net Income includes the gain, same as the income statement would show it.
      expect(result.operatingActivities.netIncome).toBe('340.00');
      expect(result.operatingActivities.adjustments).toEqual([
        expect.objectContaining({
          account: expect.objectContaining({
            id: gainOnDisposal.id,
          }) as unknown,
          amount: '-40.00',
        }),
      ]);
      expect(result.investingActivities.lines).toEqual([
        expect.objectContaining({
          account: expect.objectContaining({
            id: gainOnDisposal.id,
          }) as unknown,
          amount: '40.00',
        }),
      ]);
      // Tagging only moves where the 40 shows up — the total change in cash is unaffected.
      expect(result.operatingActivities.total).toBe('300.00');
      expect(
        new Prisma.Decimal(result.operatingActivities.total)
          .plus(result.investingActivities.total)
          .plus(result.financingActivities.total)
          .toFixed(2),
      ).toBe(result.netChangeInCash);
    });

    it('drops an Excluded-tagged revenue account out of Operating with no line elsewhere', async () => {
      const fairValueGain = {
        ...revenueAccount,
        id: 'fair-value-gain',
        code: '4950',
        name: 'Unrealized Fair Value Gain',
        cashFlowCategory: 'EXCLUDED',
      };
      const { service } = setupCashFlow([
        reportLine(revenueAccount, 0, 300),
        reportLine(fairValueGain, 0, 75),
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.netIncome).toBe('375.00');
      expect(result.operatingActivities.adjustments).toEqual([
        expect.objectContaining({ amount: '-75.00' }),
      ]);
      expect(result.investingActivities.lines).toEqual([]);
      expect(result.financingActivities.lines).toEqual([]);
      // The non-cash gain is fully backed out and shown nowhere — the net change is genuinely
      // less than net income by that amount, which is the point of tagging it Excluded.
      expect(result.operatingActivities.total).toBe('300.00');
    });

    it('treats an account tagged Cash & Cash Equivalents as cash, even when not linked in Cash & Bank', async () => {
      const overdraft = {
        ...liabilityAccount,
        id: 'overdraft',
        code: '2101',
        name: 'Bank Overdraft',
        cashFlowCategory: 'CASH_EQUIVALENT',
      };
      const { service } = setupCashFlow([
        reportLine(overdraft, 0, 100),
        reportLine(revenueAccount, 0, 100),
        reportLine(assetAccount, 200, 0),
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      const allLines = [
        ...result.operatingActivities.adjustments,
        ...result.investingActivities.lines,
        ...result.financingActivities.lines,
      ];
      expect(allLines.some((line) => line.account.id === overdraft.id)).toBe(
        false,
      );
      // Only the overdraft counts as cash here (the untagged asset is an ordinary account).
      expect(result.reconciliation.cashMovement).toBe('-100.00');
    });

    it('ignores closing entries so Net Income is not zeroed out', async () => {
      const { prisma, service } = setupCashFlow([]);

      await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(prisma.journalLine.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            journalEntry: expect.objectContaining({
              entryType: { notIn: ['CLOSING'] },
            }) as unknown,
          }) as unknown,
        }),
      );
    });

    it('defaults an untagged equity account to Financing', async () => {
      const { service } = setupCashFlow([reportLine(equityAccount, 0, 500)]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.adjustments).toEqual([]);
      expect(result.financingActivities.lines).toEqual([
        expect.objectContaining({ amount: '500.00' }),
      ]);
    });

    it('shows a non-cash disposal gain as an operating reversal plus an investing line, so investing equals the proceeds', async () => {
      const equipment = {
        ...assetAccount,
        id: 'equipment',
        code: '1201',
        name: 'Equipment',
        cashFlowCategory: 'INVESTING',
      };
      const gain = {
        ...revenueAccount,
        id: 'gain',
        code: '4111',
        name: 'Gain on Disposal of Assets',
        cashFlowCategory: 'EXCLUDED',
      };
      const { prisma, service } = setupCashFlow([
        reportLine(cashAccount, 130, 0, { entryId: 'sale' }),
        reportLine(equipment, 0, 100, { entryId: 'sale' }),
        reportLine(gain, 0, 30, { entryId: 'sale' }),
      ]);
      prisma.accountingCashAccount.findMany.mockResolvedValue([
        { glAccountId: cashAccount.id },
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.netIncome).toBe('30.00');
      expect(result.operatingActivities.total).toBe('0.00');
      expect(result.investingActivities.total).toBe('130.00');
      expect(result.reconciliation.isReconciled).toBe(true);
    });

    it('only adds back depreciation when its entry touches no investing or financing account', async () => {
      const depreciation = {
        ...expenseAccount,
        id: 'depreciation',
        code: '5101',
        name: 'Depreciation Expense',
        cashFlowCategory: 'EXCLUDED',
      };
      const accumulated = {
        ...assetAccount,
        id: 'accumulated-depreciation',
        code: '1205',
        name: 'Accumulated Depreciation',
        cashFlowCategory: 'EXCLUDED',
      };
      const { service } = setupCashFlow([
        reportLine(depreciation, 50, 0),
        reportLine(accumulated, 0, 50),
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.operatingActivities.netIncome).toBe('-50.00');
      expect(result.operatingActivities.total).toBe('0.00');
      expect(result.investingActivities.lines).toEqual([]);
      expect(result.reconciliation.isReconciled).toBe(true);
    });

    it('reports a reconciliation gap when cash moved by more than the sections explain', async () => {
      const unclassified = {
        ...liabilityAccount,
        id: 'unclassified',
        code: '2900',
        name: 'Suspense',
        cashFlowCategory: 'EXCLUDED',
      };
      const { prisma, service } = setupCashFlow([
        reportLine(cashAccount, 100, 0),
        reportLine(revenueAccount, 0, 60),
        reportLine(unclassified, 0, 40),
      ]);
      prisma.accountingCashAccount.findMany.mockResolvedValue([
        { glAccountId: cashAccount.id },
      ]);

      const result = await service.cashFlowStatement(tenantId, {
        fromDate: '2026-07-01',
        toDate: '2026-07-31',
      });

      expect(result.reconciliation).toEqual({
        netChangeInCash: '60.00',
        cashMovement: '100.00',
        difference: '-40.00',
        isReconciled: false,
      });
    });
  });

  describe('account activity', () => {
    const account = (
      base: TestAccount,
      extra: Record<string, unknown> = {},
    ) => ({
      ...base,
      parentAccountId: null,
      classification: null,
      accountGroup: null,
      cashFlowCategory: null,
      ...extra,
    });
    const chart = [
      account(assetAccount, {
        accountGroup: {
          id: 'cash-group',
          code: 'CASH',
          name: 'Cash at bank',
          cashFlowCategory: null,
          classification: {
            id: 'current-assets',
            code: 'CA',
            name: 'Current assets',
            category: GLAccountCategory.ASSET,
            cashFlowCategory: null,
          },
        },
      }),
      account(
        { ...assetAccount, id: 'sub-account', code: '1101' },
        { parentAccountId: assetAccount.id },
      ),
      account(revenueAccount),
      account(expenseAccount),
    ];

    const sums = (accountId: string, debit: number, credit: number) => ({
      glAccountId: accountId,
      _sum: {
        baseDebit: new Prisma.Decimal(debit),
        baseCredit: new Prisma.Decimal(credit),
      },
      _count: { _all: 1 },
    });

    function activity(yearStart = '2026-01-01T00:00:00.000Z') {
      const { prisma } = setup([], chart);
      const extended = {
        ...prisma,
        fiscalYear: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ startDate: new Date(yearStart) }),
        },
      };
      return {
        prisma: extended,
        service: new ReportsService(extended as unknown as PrismaService),
      };
    }

    const range = { fromDate: '2026-07-01', toDate: '2026-07-31' };
    const ids = (result: { accounts: { account: { id: string } }[] }) =>
      result.accounts.map((row) => row.account.id);

    it('includes each account once across overlapping selections', async () => {
      const { service } = activity();

      const result = await service.accountActivity(tenantId, {
        ...range,
        accountIds: [assetAccount.id, 'sub-account'],
        accountGroupIds: ['cash-group'],
        classificationIds: ['current-assets'],
        categories: [GLAccountCategory.REVENUE],
      });

      expect(ids(result)).toEqual([
        assetAccount.id,
        'sub-account',
        revenueAccount.id,
      ]);
    });

    it('rejects an empty selection and an account from elsewhere', async () => {
      const { service } = activity();

      await expect(service.accountActivity(tenantId, range)).rejects.toThrow(
        'Select at least one',
      );
      await expect(
        service.accountActivity(tenantId, {
          ...range,
          accountIds: ['another-tenants-account'],
        }),
      ).rejects.toThrow('GL account not found');
    });

    it('carries balances forward but restarts income each fiscal year', async () => {
      const { prisma, service } = activity('2026-04-01T00:00:00.000Z');
      prisma.journalLine.groupBy
        .mockResolvedValueOnce([sums(assetAccount.id, 100, 0)])
        .mockResolvedValueOnce([sums(revenueAccount.id, 0, 40)])
        .mockResolvedValueOnce([sums(revenueAccount.id, 0, 10)]);

      const result = await service.accountActivity(tenantId, {
        ...range,
        accountIds: [assetAccount.id, revenueAccount.id],
      });

      const calls = prisma.journalLine.groupBy.mock.calls as unknown as Array<
        [
          {
            where: {
              tenantId: string;
              glAccountId: { in: string[] };
              journalEntry: { transactionDate: { gte?: Date } };
            };
          },
        ]
      >;
      expect(calls.every(([call]) => call.where.tenantId === tenantId)).toBe(
        true,
      );
      expect(
        calls[0][0].where.journalEntry.transactionDate.gte,
      ).toBeUndefined();
      expect(calls[1][0].where.glAccountId.in).toEqual([revenueAccount.id]);
      expect(calls[1][0].where.journalEntry.transactionDate.gte).toEqual(
        new Date('2026-04-01T00:00:00.000Z'),
      );
      expect(
        result.accounts.map((row) => [row.openingBalance, row.closingBalance]),
      ).toEqual([
        ['100.00', '100.00'],
        // Its sub-account comes with it.
        ['0.00', '0.00'],
        ['40.00', '50.00'],
      ]);
    });

    it('keeps a separate running balance per account across pages', async () => {
      const { prisma, service } = activity();
      prisma.journalLine.groupBy
        .mockResolvedValueOnce([sums(assetAccount.id, 100, 0)])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([sums(assetAccount.id, 50, 20)]);
      prisma.journalLine.findMany
        // The first page, which only feeds the running balances.
        .mockResolvedValueOnce([reportLine(assetAccount, 50, 0)])
        .mockResolvedValueOnce([
          reportLine(assetAccount, 0, 20),
          reportLine(expenseAccount, 5, 0),
        ]);

      const result = await service.accountActivity(tenantId, {
        ...range,
        accountIds: [assetAccount.id, expenseAccount.id],
        page: 2,
        pageSize: 2,
      });

      expect(result.lines.map((line) => line.runningBalance)).toEqual([
        '130.00',
        '5.00',
      ]);
      expect(result.lines[0]).toMatchObject({ journalEntryId: 'journal-1' });
      expect(prisma.journalLine.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ skip: 2, take: 2 }),
      );
    });
  });
});
