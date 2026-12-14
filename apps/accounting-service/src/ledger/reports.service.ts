import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashFlowCategory,
  GLAccountCategory,
  JournalEntryType,
  JournalStatus,
  NormalBalance,
  Prisma,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AccountActivityReportQueryDto,
  BalanceSheetReportQueryDto,
  CashFlowReportQueryDto,
  GeneralLedgerReportQueryDto,
  IncomeSeriesReportQueryDto,
  IncomeStatementReportQueryDto,
  TrialBalanceReportQueryDto,
} from './dto/accounting-reports.dto';

const reportLineInclude = {
  journalEntry: {
    select: {
      id: true,
      journalNumber: true,
      status: true,
      transactionDate: true,
      postingDate: true,
      description: true,
      reference: true,
      transactionCurrency: true,
      sourceModule: true,
      sourceRecordId: true,
    },
  },
  glAccount: {
    select: {
      id: true,
      code: true,
      name: true,
      category: true,
      normalBalance: true,
      cashFlowCategory: true,
      classification: {
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          cashFlowCategory: true,
        },
      },
      accountGroup: {
        select: {
          id: true,
          code: true,
          name: true,
          cashFlowCategory: true,
          classification: {
            select: {
              id: true,
              code: true,
              name: true,
              category: true,
              cashFlowCategory: true,
            },
          },
        },
      },
    },
  },
  subledgerAccount: { select: { id: true, code: true, name: true } },
  costCentre: { select: { id: true, code: true, name: true } },
} satisfies Prisma.JournalLineInclude;

const reportJournalStatuses = [JournalStatus.POSTED, JournalStatus.REVERSED];
const zero = new Prisma.Decimal(0);

type ReportLine = Prisma.JournalLineGetPayload<{
  include: typeof reportLineInclude;
}>;

type AccountSummary = {
  id: string;
  code: string;
  name: string;
  category: GLAccountCategory;
  normalBalance?: NormalBalance;
  classification: {
    id: string | null;
    code: string;
    name: string;
    category: GLAccountCategory;
  };
  accountGroup: {
    id: string | null;
    code: string;
    name: string;
  };
  hierarchyPath: string[];
  isLegacyUnclassified: boolean;
};

type AccountGroupRow = {
  account: AccountSummary;
  debitBalance: string;
  creditBalance: string;
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async generalLedger(tenantId: string, query: GeneralLedgerReportQueryDto) {
    const period = query.fiscalPeriodId
      ? await this.findFiscalPeriod(tenantId, query.fiscalPeriodId)
      : undefined;
    const fromDate = query.fromDate
      ? this.startOfDay(query.fromDate)
      : period?.startDate;
    const toDate = query.toDate ? this.endOfDay(query.toDate) : period?.endDate;

    const lines = await this.findReportLines(tenantId, {
      accountId: query.accountId,
      costCentreId: query.costCentreId,
      subledgerId: query.subledgerId,
      currency: query.currency,
      fiscalPeriodId: query.fiscalPeriodId,
      fromDate,
      toDate,
    });
    const openingLines = fromDate
      ? await this.findReportLines(tenantId, {
          accountId: query.accountId,
          costCentreId: query.costCentreId,
          subledgerId: query.subledgerId,
          currency: query.currency,
          beforeDate: fromDate,
        })
      : [];

    const openingBalance = this.sumMovements(openingLines);
    const totalDebit = this.sum(lines, 'baseDebit');
    const totalCredit = this.sum(lines, 'baseCredit');
    const periodMovement = this.sumMovements(lines);
    let runningBalance = openingBalance;

    return {
      filters: query,
      openingBalance: this.money(openingBalance),
      totalDebit: this.money(totalDebit),
      totalCredit: this.money(totalCredit),
      closingBalance: this.money(openingBalance.plus(periodMovement)),
      lines: lines.map((line) => {
        runningBalance = runningBalance.plus(this.lineMovement(line));
        return {
          journalDate: line.journalEntry.transactionDate,
          postingDate: line.journalEntry.postingDate,
          journalNumber: line.journalEntry.journalNumber,
          journalStatus: line.journalEntry.status,
          description: line.description ?? line.journalEntry.description,
          account: this.accountSummary(line.glAccount),
          subledger: line.subledgerAccount,
          costCentre: line.costCentre,
          debit: this.money(line.baseDebit),
          credit: this.money(line.baseCredit),
          runningBalance: this.money(runningBalance),
          transactionCurrency: line.journalEntry.transactionCurrency,
          sourceModule: line.journalEntry.sourceModule,
          sourceRecordId: line.journalEntry.sourceRecordId,
        };
      }),
    };
  }

  async accountActivity(
    tenantId: string,
    query: AccountActivityReportQueryDto,
  ) {
    const fromDate = this.startOfDay(query.fromDate)!;
    const toDate = this.endOfDay(query.toDate)!;
    if (fromDate > toDate) {
      throw new BadRequestException('From date must not be after to date');
    }
    const accounts = await this.selectAccounts(tenantId, query);
    const accountIds = accounts.map((account) => account.id);

    // Income and expense balances restart each fiscal year; the rest carry all history.
    const yearStart = await this.fiscalYearStart(tenantId, fromDate);
    const resets = (category: GLAccountCategory) =>
      category === GLAccountCategory.REVENUE ||
      category === GLAccountCategory.EXPENSE;
    const carriedIds = accounts
      .filter((account) => !resets(account.category))
      .map((account) => account.id);
    const resettingIds = accounts
      .filter((account) => resets(account.category))
      .map((account) => account.id);

    const posted = (transactionDate: Prisma.DateTimeFilter) => ({
      tenantId,
      status: { in: reportJournalStatuses },
      transactionDate,
    });
    const periodWhere: Prisma.JournalLineWhereInput = {
      tenantId,
      glAccountId: { in: accountIds },
      journalEntry: posted({ gte: fromDate, lte: toDate }),
    };
    const orderBy: Prisma.JournalLineOrderByWithRelationInput[] = [
      { journalEntry: { transactionDate: 'asc' } },
      { journalEntry: { journalNumber: 'asc' } },
      { lineNumber: 'asc' },
      { id: 'asc' },
    ];
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const skip = (page - 1) * pageSize;

    const [carried, resetting, period, earlier, lines] = await Promise.all([
      this.sumByAccount({
        tenantId,
        glAccountId: { in: carriedIds },
        journalEntry: posted({ lt: fromDate }),
      }),
      this.sumByAccount({
        tenantId,
        glAccountId: { in: resettingIds },
        journalEntry: posted({ gte: yearStart, lt: fromDate }),
      }),
      this.sumByAccount(periodWhere),
      // The lines on earlier pages, so running balances continue across pages.
      skip > 0
        ? this.prisma.journalLine.findMany({
            where: periodWhere,
            orderBy,
            take: skip,
            select: { glAccountId: true, baseDebit: true, baseCredit: true },
          })
        : Promise.resolve([]),
      this.prisma.journalLine.findMany({
        where: periodWhere,
        orderBy,
        skip,
        take: pageSize,
        include: reportLineInclude,
      }),
    ]);

    const running = new Map<string, Prisma.Decimal>();
    const normalBalances = new Map<string, NormalBalance>();
    const movement = (
      accountId: string,
      debit: Prisma.Decimal,
      credit: Prisma.Decimal,
    ) =>
      normalBalances.get(accountId) === NormalBalance.DEBIT
        ? debit.minus(credit)
        : credit.minus(debit);

    let totalDebit = zero;
    let totalCredit = zero;
    let totalLines = 0;
    const summaries = accounts.map((account) => {
      normalBalances.set(account.id, account.normalBalance);
      const before = carried.get(account.id) ?? resetting.get(account.id);
      const during = period.get(account.id);
      const opening = movement(
        account.id,
        before?.debit ?? zero,
        before?.credit ?? zero,
      );
      const debit = during?.debit ?? zero;
      const credit = during?.credit ?? zero;
      totalDebit = totalDebit.plus(debit);
      totalCredit = totalCredit.plus(credit);
      totalLines += during?.count ?? 0;
      running.set(account.id, opening);
      return {
        account: this.accountSummary(account),
        openingBalance: this.money(opening),
        totalDebit: this.money(debit),
        totalCredit: this.money(credit),
        closingBalance: this.money(
          opening.plus(movement(account.id, debit, credit)),
        ),
        lineCount: during?.count ?? 0,
      };
    });

    const advance = (line: {
      glAccountId: string;
      baseDebit: Prisma.Decimal;
      baseCredit: Prisma.Decimal;
    }) => {
      const balance = (running.get(line.glAccountId) ?? zero).plus(
        movement(line.glAccountId, line.baseDebit, line.baseCredit),
      );
      running.set(line.glAccountId, balance);
      return balance;
    };
    earlier.forEach(advance);

    return {
      fromDate: query.fromDate,
      toDate: query.toDate,
      accounts: summaries,
      totalDebit: this.money(totalDebit),
      totalCredit: this.money(totalCredit),
      page,
      pageSize,
      totalLines,
      lines: lines.map((line) => ({
        id: line.id,
        journalEntryId: line.journalEntry.id,
        journalDate: line.journalEntry.transactionDate,
        journalNumber: line.journalEntry.journalNumber,
        reference: line.journalEntry.reference,
        description: line.description ?? line.journalEntry.description,
        accountId: line.glAccountId,
        accountCode: line.glAccount.code,
        accountName: line.glAccount.name,
        debit: this.money(line.baseDebit),
        credit: this.money(line.baseCredit),
        runningBalance: this.money(advance(line)),
      })),
    };
  }

  /**
   * Every account the selection covers, once each: the chosen accounts, those in the chosen
   * groups, classifications and types, and all their sub-accounts.
   */
  private async selectAccounts(
    tenantId: string,
    query: AccountActivityReportQueryDto,
  ) {
    const accountIds = new Set(query.accountIds ?? []);
    const groupIds = new Set(query.accountGroupIds ?? []);
    const classificationIds = new Set(query.classificationIds ?? []);
    const categories = new Set(query.categories ?? []);
    if (
      !accountIds.size &&
      !groupIds.size &&
      !classificationIds.size &&
      !categories.size
    ) {
      throw new BadRequestException(
        'Select at least one account, account group, classification or account type',
      );
    }

    const all = await this.prisma.gLAccount.findMany({
      where: { tenantId },
      select: {
        ...reportLineInclude.glAccount.select,
        parentAccountId: true,
      },
      orderBy: { code: 'asc' },
    });
    const known = new Set(all.map((account) => account.id));
    if ([...accountIds].some((id) => !known.has(id))) {
      throw new NotFoundException('GL account not found');
    }

    const selected = new Set(
      all
        .filter((account) => {
          // The account's own classification wins; grouped accounts fall back to their group's.
          const classificationId =
            account.classification?.id ??
            account.accountGroup?.classification.id;
          return (
            accountIds.has(account.id) ||
            (account.accountGroup && groupIds.has(account.accountGroup.id)) ||
            (classificationId && classificationIds.has(classificationId)) ||
            categories.has(account.category)
          );
        })
        .map((account) => account.id),
    );
    // Repeat until no new sub-account turns up, whatever order the accounts come in.
    let size = -1;
    while (size !== selected.size) {
      size = selected.size;
      for (const account of all) {
        if (account.parentAccountId && selected.has(account.parentAccountId)) {
          selected.add(account.id);
        }
      }
    }
    return all.filter((account) => selected.has(account.id));
  }

  private async sumByAccount(where: Prisma.JournalLineWhereInput) {
    const rows = await this.prisma.journalLine.groupBy({
      by: ['glAccountId'],
      where,
      _sum: { baseDebit: true, baseCredit: true },
      _count: { _all: true },
    });
    return new Map(
      rows.map((row) => [
        row.glAccountId,
        {
          debit: row._sum.baseDebit ?? zero,
          credit: row._sum.baseCredit ?? zero,
          count: row._count._all,
        },
      ]),
    );
  }

  /** The start of the fiscal year holding the date, from the set-up years or the start month. */
  private async fiscalYearStart(tenantId: string, date: Date) {
    const year = await this.prisma.fiscalYear.findFirst({
      where: { tenantId, startDate: { lte: date }, endDate: { gte: date } },
      select: { startDate: true },
    });
    if (year) return year.startDate;
    const config = await this.prisma.accountingTenantConfig.findUnique({
      where: { tenantId },
      select: { fiscalYearStartMonth: true },
    });
    const month = (config?.fiscalYearStartMonth ?? 1) - 1;
    const startYear =
      date.getUTCMonth() >= month
        ? date.getUTCFullYear()
        : date.getUTCFullYear() - 1;
    return new Date(Date.UTC(startYear, month, 1));
  }

  async trialBalance(tenantId: string, query: TrialBalanceReportQueryDto) {
    const asOfDate = await this.resolveAsOfDate(tenantId, query);
    const [accounts, lines] = await Promise.all([
      this.prisma.gLAccount.findMany({
        where: { tenantId },
        include: {
          classification: {
            select: { id: true, code: true, name: true, category: true },
          },
          accountGroup: {
            select: {
              id: true,
              code: true,
              name: true,
              classification: {
                select: { id: true, code: true, name: true, category: true },
              },
            },
          },
        },
        orderBy: { code: 'asc' },
      }),
      this.findReportLines(tenantId, { toDate: asOfDate }),
    ]);
    const movementByAccount = this.movementByAccount(lines);
    const grouped = this.emptyAccountGroups();
    let totalDebit = zero;
    let totalCredit = zero;

    for (const account of accounts) {
      const movement = movementByAccount.get(account.id) ?? zero;
      if (!query.includeZeroBalances && movement.isZero()) continue;
      const balance = this.normalBalanceAmount(movement, account.normalBalance);
      totalDebit = totalDebit.plus(balance.debit);
      totalCredit = totalCredit.plus(balance.credit);
      grouped[account.category].push({
        account: this.accountSummary(account),
        debitBalance: this.money(balance.debit),
        creditBalance: this.money(balance.credit),
      });
    }

    return {
      asOfDate,
      accounts: grouped,
      hierarchy: this.groupRowsByHierarchy(Object.values(grouped).flat()),
      totalDebit: this.money(totalDebit),
      totalCredit: this.money(totalCredit),
      imbalanceAmount: this.money(totalDebit.minus(totalCredit)),
    };
  }

  async incomeStatement(
    tenantId: string,
    query: IncomeStatementReportQueryDto,
  ) {
    const period = query.fiscalPeriodId
      ? await this.findFiscalPeriod(tenantId, query.fiscalPeriodId)
      : undefined;
    const fromDate = this.startOfDay(query.fromDate ?? period?.startDate);
    const toDate = this.endOfDay(query.toDate ?? period?.endDate);
    if (!fromDate || !toDate) {
      throw new BadRequestException('fromDate and toDate are required');
    }

    const lines = await this.findReportLines(tenantId, {
      fromDate,
      toDate,
      fiscalPeriodId: query.fiscalPeriodId,
      costCentreId: query.costCentreId,
      categories: [GLAccountCategory.REVENUE, GLAccountCategory.EXPENSE],
    });
    const accounts = this.statementAccounts(lines);
    let totalRevenue = zero;
    let totalExpenses = zero;
    const revenueAccounts = [];
    const expenseAccounts = [];

    for (const account of accounts.values()) {
      const amount =
        account.category === GLAccountCategory.REVENUE
          ? account.credit.minus(account.debit)
          : account.debit.minus(account.credit);
      const row = {
        account: this.accountSummary(account),
        amount: this.money(amount),
      };
      if (account.category === GLAccountCategory.REVENUE) {
        totalRevenue = totalRevenue.plus(amount);
        revenueAccounts.push(row);
      } else {
        totalExpenses = totalExpenses.plus(amount);
        expenseAccounts.push(row);
      }
    }

    return {
      fromDate,
      toDate,
      revenueAccounts,
      expenseAccounts,
      hierarchy: this.groupRowsByHierarchy([
        ...revenueAccounts,
        ...expenseAccounts,
      ]),
      totalRevenue: this.money(totalRevenue),
      totalExpenses: this.money(totalExpenses),
      netProfitOrLoss: this.money(totalRevenue.minus(totalExpenses)),
    };
  }

  /**
   * Revenue and expense totals for each requested range, summed in the database. Follows the
   * Income Statement's rules (posted and reversed journals, base currency, revenue as credit less
   * debit, expenses as debit less credit) so the two always agree.
   */
  private parseSeriesRanges(ranges: string) {
    return ranges.split(',').map((pair) => {
      const [fromDate, toDate] = pair.split(':');
      if (toDate < fromDate) {
        throw new BadRequestException(`Range ${pair} ends before it starts`);
      }
      return { fromDate, toDate };
    });
  }

  /** Operating, investing and financing totals for each range, for charting cash flow over time. */
  async cashFlowSeries(tenantId: string, query: IncomeSeriesReportQueryDto) {
    const ranges = this.parseSeriesRanges(query.ranges);
    return Promise.all(
      ranges.map(async ({ fromDate, toDate }) => {
        const report = await this.cashFlowStatement(tenantId, {
          fromDate,
          toDate,
        });
        return {
          fromDate,
          toDate,
          operating: report.operatingActivities.total,
          investing: report.investingActivities.total,
          financing: report.financingActivities.total,
          netChangeInCash: report.netChangeInCash,
        };
      }),
    );
  }

  async incomeSeries(tenantId: string, query: IncomeSeriesReportQueryDto) {
    const ranges = this.parseSeriesRanges(query.ranges);
    const categories = [GLAccountCategory.REVENUE, GLAccountCategory.EXPENSE];

    const accounts = await this.prisma.gLAccount.findMany({
      where: { tenantId, category: { in: categories } },
      select: { id: true, category: true },
    });
    const categoryById = new Map(
      accounts.map((account) => [account.id, account.category]),
    );

    return Promise.all(
      ranges.map(async ({ fromDate, toDate }) => {
        const rows = await this.prisma.journalLine.groupBy({
          by: ['glAccountId'],
          where: {
            tenantId,
            glAccount: { category: { in: categories } },
            journalEntry: {
              tenantId,
              status: { in: reportJournalStatuses },
              transactionDate: {
                gte: this.startOfDay(fromDate),
                lte: this.endOfDay(toDate),
              },
            },
          },
          _sum: { baseDebit: true, baseCredit: true },
        });

        let totalRevenue = zero;
        let totalExpenses = zero;
        for (const row of rows) {
          const debit = row._sum.baseDebit ?? zero;
          const credit = row._sum.baseCredit ?? zero;
          if (categoryById.get(row.glAccountId) === GLAccountCategory.REVENUE) {
            totalRevenue = totalRevenue.plus(credit.minus(debit));
          } else {
            totalExpenses = totalExpenses.plus(debit.minus(credit));
          }
        }
        return {
          fromDate,
          toDate,
          totalRevenue: this.money(totalRevenue),
          totalExpenses: this.money(totalExpenses),
        };
      }),
    );
  }

  async balanceSheet(tenantId: string, query: BalanceSheetReportQueryDto) {
    const asOfDate = await this.resolveAsOfDate(tenantId, query);
    const lines = await this.findReportLines(tenantId, {
      toDate: asOfDate,
      categories: [
        GLAccountCategory.ASSET,
        GLAccountCategory.LIABILITY,
        GLAccountCategory.EQUITY,
      ],
    });
    const accounts = this.statementAccounts(lines);
    const assets = [];
    const liabilities = [];
    const equity = [];
    let totalAssets = zero;
    let totalLiabilities = zero;
    let totalEquity = zero;

    for (const account of accounts.values()) {
      const amount =
        account.category === GLAccountCategory.ASSET
          ? account.debit.minus(account.credit)
          : account.credit.minus(account.debit);
      if (amount.isZero()) continue;
      const row = {
        account: this.accountSummary(account),
        amount: this.money(amount),
      };
      if (account.category === GLAccountCategory.ASSET) {
        totalAssets = totalAssets.plus(amount);
        assets.push(row);
      } else if (account.category === GLAccountCategory.LIABILITY) {
        totalLiabilities = totalLiabilities.plus(amount);
        liabilities.push(row);
      } else {
        totalEquity = totalEquity.plus(amount);
        equity.push(row);
      }
    }

    return {
      asOfDate,
      assets,
      liabilities,
      equity,
      hierarchy: this.groupRowsByHierarchy([
        ...assets,
        ...liabilities,
        ...equity,
      ]),
      totalAssets: this.money(totalAssets),
      totalLiabilities: this.money(totalLiabilities),
      totalEquity: this.money(totalEquity),
      imbalanceAmount: this.money(
        totalAssets.minus(totalLiabilities.plus(totalEquity)),
      ),
    };
  }

  /**
   * Indirect-method Cash Flow Statement. Net Income is the starting line; every other account
   * resolves to Operating (the default for asset/liability), Financing (the default for equity),
   * Investing, Financing, Cash & Cash Equivalents or Excluded — see resolveCashFlowCategory.
   * Accounts linked in Cash & Bank, and accounts tagged Cash & Cash Equivalents (e.g. an
   * overdraft repayable on demand), make up the opening/closing cash figures instead of a section.
   * A revenue/expense account is normally left out entirely (it's already inside Net Income);
   * tagging one Investing/Financing backs it out of Operating and shows its own cash effect in
   * that section — e.g. a "Gain on Sale of Equipment" account tagged Investing. Tagging one
   * Excluded (a non-cash item such as depreciation or a disposal gain/loss) backs it out of
   * Operating too, and shows it in Investing/Financing only when the same journal entry also
   * touches an account in that section (the asset being sold), so depreciation is just added back.
   * Closing entries are ignored: they only move profit into equity and would zero out Net Income.
   * The result carries a reconciliation of the three sections against the cash accounts' movement.
   */
  async cashFlowStatement(tenantId: string, query: CashFlowReportQueryDto) {
    const period = query.fiscalPeriodId
      ? await this.findFiscalPeriod(tenantId, query.fiscalPeriodId)
      : undefined;
    const fromDate = this.startOfDay(query.fromDate ?? period?.startDate);
    const toDate = this.endOfDay(query.toDate ?? period?.endDate);
    if (!fromDate || !toDate) {
      throw new BadRequestException('fromDate and toDate are required');
    }

    const [periodLines, openingCashLines, cashAccounts] = await Promise.all([
      this.findReportLines(tenantId, {
        fromDate,
        toDate,
        fiscalPeriodId: query.fiscalPeriodId,
        excludeEntryTypes: [JournalEntryType.CLOSING],
      }),
      this.findReportLines(tenantId, { beforeDate: fromDate }),
      this.prisma.accountingCashAccount.findMany({
        where: { tenantId },
        select: { glAccountId: true },
      }),
    ]);
    const cashAccountIds = new Set(cashAccounts.map((a) => a.glAccountId));
    for (const line of [...periodLines, ...openingCashLines]) {
      if (
        this.resolveCashFlowCategory(line.glAccount) ===
        CashFlowCategory.CASH_EQUIVALENT
      ) {
        cashAccountIds.add(line.glAccountId);
      }
    }

    const openingCash = this.sumIds(
      this.movementByAccount(openingCashLines),
      cashAccountIds,
    );
    const periodMovement = this.movementByAccount(periodLines);
    const cashMovement = this.sumIds(periodMovement, cashAccountIds);
    const closingCash = openingCash.plus(cashMovement);

    const accounts = this.statementAccounts(periodLines);
    // Which investing/financing accounts each journal entry touches, and each income/expense
    // account's lines — used to place the investing half of a non-cash item (see doc above).
    const entrySections = new Map<string, Set<CashFlowCategory>>();
    const linesByAccount = new Map<string, ReportLine[]>();
    for (const line of periodLines) {
      const { category } = line.glAccount;
      if (
        category === GLAccountCategory.REVENUE ||
        category === GLAccountCategory.EXPENSE
      ) {
        const list = linesByAccount.get(line.glAccountId) ?? [];
        list.push(line);
        linesByAccount.set(line.glAccountId, list);
        continue;
      }
      if (cashAccountIds.has(line.glAccountId)) continue;
      const section = this.balanceSheetCashFlowCategory(line.glAccount);
      if (
        section === CashFlowCategory.INVESTING ||
        section === CashFlowCategory.FINANCING
      ) {
        const sections = entrySections.get(line.journalEntryId) ?? new Set();
        sections.add(section);
        entrySections.set(line.journalEntryId, sections);
      }
    }
    let netIncome = zero;
    let totalOperating = zero;
    let totalInvesting = zero;
    let totalFinancing = zero;
    const operatingAdjustments: Array<{
      account: AccountSummary;
      amount: string;
    }> = [];
    const investingLines: Array<{ account: AccountSummary; amount: string }> =
      [];
    const financingLines: Array<{ account: AccountSummary; amount: string }> =
      [];

    for (const account of accounts.values()) {
      if (cashAccountIds.has(account.id)) continue; // makes up opening/closing cash instead
      const movement = account.debit.minus(account.credit);
      if (movement.isZero()) continue;
      const normalChange =
        account.normalBalance === NormalBalance.DEBIT
          ? movement
          : movement.negated();
      // Debit-normal (asset/expense) growth uses cash; credit-normal (liability/equity/revenue)
      // growth is a source of it.
      const cashEffect =
        account.category === GLAccountCategory.ASSET ||
        account.category === GLAccountCategory.EXPENSE
          ? normalChange.negated()
          : normalChange;
      const isRevenueOrExpense =
        account.category === GLAccountCategory.REVENUE ||
        account.category === GLAccountCategory.EXPENSE;

      if (isRevenueOrExpense) {
        // Already fully inside Net Income (just computed); only pull it back out — with a
        // matching line in its own section — if it's tagged as non-operating.
        netIncome =
          account.category === GLAccountCategory.REVENUE
            ? netIncome.plus(normalChange)
            : netIncome.minus(normalChange);
        const category = this.resolveCashFlowCategory(account);
        if (
          category === CashFlowCategory.OPERATING ||
          category === CashFlowCategory.CASH_EQUIVALENT ||
          !category
        ) {
          continue;
        }
        const row = {
          account: this.accountSummary(account),
          amount: this.money(cashEffect),
        };
        operatingAdjustments.push({
          account: row.account,
          amount: this.money(cashEffect.negated()),
        });
        totalOperating = totalOperating.minus(cashEffect);
        if (category === CashFlowCategory.INVESTING) {
          investingLines.push(row);
          totalInvesting = totalInvesting.plus(cashEffect);
        } else if (category === CashFlowCategory.FINANCING) {
          financingLines.push(row);
          totalFinancing = totalFinancing.plus(cashEffect);
        } else if (category === CashFlowCategory.EXCLUDED) {
          // Non-cash item: its cash side is whichever investing/financing account the same
          // entry moves (the asset sold, the liability settled), if any.
          let investingShare = zero;
          let financingShare = zero;
          for (const line of linesByAccount.get(account.id) ?? []) {
            const sections = entrySections.get(line.journalEntryId);
            const lineEffect = line.baseCredit.minus(line.baseDebit);
            if (sections?.has(CashFlowCategory.INVESTING)) {
              investingShare = investingShare.plus(lineEffect);
            } else if (sections?.has(CashFlowCategory.FINANCING)) {
              financingShare = financingShare.plus(lineEffect);
            }
          }
          if (!investingShare.isZero()) {
            investingLines.push({
              account: row.account,
              amount: this.money(investingShare),
            });
            totalInvesting = totalInvesting.plus(investingShare);
          }
          if (!financingShare.isZero()) {
            financingLines.push({
              account: row.account,
              amount: this.money(financingShare),
            });
            totalFinancing = totalFinancing.plus(financingShare);
          }
        }
        continue;
      }

      const category = this.balanceSheetCashFlowCategory(account);
      const row = {
        account: this.accountSummary(account),
        amount: this.money(cashEffect),
      };
      if (category === CashFlowCategory.OPERATING) {
        operatingAdjustments.push(row);
        totalOperating = totalOperating.plus(cashEffect);
      } else if (category === CashFlowCategory.INVESTING) {
        investingLines.push(row);
        totalInvesting = totalInvesting.plus(cashEffect);
      } else if (category === CashFlowCategory.FINANCING) {
        financingLines.push(row);
        totalFinancing = totalFinancing.plus(cashEffect);
      }
      // EXCLUDED (a non-cash-tagged balance sheet account): dropped entirely, on purpose.
    }

    totalOperating = totalOperating.plus(netIncome);
    const netChangeInCash = totalOperating
      .plus(totalInvesting)
      .plus(totalFinancing);

    return {
      fromDate,
      toDate,
      operatingActivities: {
        netIncome: this.money(netIncome),
        adjustments: operatingAdjustments,
        total: this.money(totalOperating),
      },
      investingActivities: {
        lines: investingLines,
        total: this.money(totalInvesting),
      },
      financingActivities: {
        lines: financingLines,
        total: this.money(totalFinancing),
      },
      netChangeInCash: this.money(netChangeInCash),
      openingCash: this.money(openingCash),
      closingCash: this.money(closingCash),
      // The three sections must add up to what the cash accounts actually did; a gap means an
      // account that holds cash isn't linked/tagged as cash, or an account is tagged wrongly.
      reconciliation: {
        netChangeInCash: this.money(netChangeInCash),
        cashMovement: this.money(cashMovement),
        difference: this.money(netChangeInCash.minus(cashMovement)),
        isReconciled: netChangeInCash.minus(cashMovement).abs().lessThan(0.005),
      },
    };
  }

  /** A balance sheet account's section: its own tag (account, group, classification), else
   *  Financing for equity and Operating for everything else. */
  private balanceSheetCashFlowCategory(account: {
    category: GLAccountCategory;
    cashFlowCategory: CashFlowCategory | null;
    classification?: { cashFlowCategory: CashFlowCategory | null } | null;
    accountGroup?: {
      cashFlowCategory: CashFlowCategory | null;
      classification: { cashFlowCategory: CashFlowCategory | null };
    } | null;
  }): CashFlowCategory {
    return (
      this.resolveCashFlowCategory(account) ??
      (account.category === GLAccountCategory.EQUITY
        ? CashFlowCategory.FINANCING
        : CashFlowCategory.OPERATING)
    );
  }

  /** Cash accounts are handled by the caller before this is reached. For
   *  everything else: the account's own tag, then its group's, then its classification's —
   *  the classification is read off the group when the account has one, off the account
   *  directly otherwise. Revenue/expense accounts with no tag anywhere return null (see
   *  cashFlowStatement's isRevenueOrExpense branch); balance sheet accounts get their default
   *  from balanceSheetCashFlowCategory. */
  private resolveCashFlowCategory(account: {
    category: GLAccountCategory;
    cashFlowCategory: CashFlowCategory | null;
    classification?: { cashFlowCategory: CashFlowCategory | null } | null;
    accountGroup?: {
      cashFlowCategory: CashFlowCategory | null;
      classification: { cashFlowCategory: CashFlowCategory | null };
    } | null;
  }): CashFlowCategory | null {
    return (
      account.cashFlowCategory ??
      account.accountGroup?.cashFlowCategory ??
      account.accountGroup?.classification.cashFlowCategory ??
      account.classification?.cashFlowCategory ??
      null
    );
  }

  private sumIds(movements: Map<string, Prisma.Decimal>, ids: Set<string>) {
    let total = zero;
    for (const id of ids) total = total.plus(movements.get(id) ?? zero);
    return total;
  }

  private async findReportLines(
    tenantId: string,
    filters: {
      accountId?: string;
      fromDate?: Date;
      toDate?: Date;
      beforeDate?: Date;
      fiscalPeriodId?: string;
      costCentreId?: string;
      subledgerId?: string;
      currency?: string;
      categories?: GLAccountCategory[];
      excludeEntryTypes?: JournalEntryType[];
    },
  ) {
    return this.prisma.journalLine.findMany({
      where: {
        tenantId,
        ...(filters.accountId ? { glAccountId: filters.accountId } : {}),
        ...(filters.costCentreId ? { costCentreId: filters.costCentreId } : {}),
        ...(filters.subledgerId
          ? { subledgerAccountId: filters.subledgerId }
          : {}),
        ...(filters.categories
          ? { glAccount: { category: { in: filters.categories } } }
          : {}),
        journalEntry: {
          tenantId,
          status: { in: reportJournalStatuses },
          ...(filters.excludeEntryTypes
            ? { entryType: { notIn: filters.excludeEntryTypes } }
            : {}),
          ...(filters.fiscalPeriodId
            ? { fiscalPeriodId: filters.fiscalPeriodId }
            : {}),
          ...(filters.currency
            ? { transactionCurrency: filters.currency }
            : {}),
          transactionDate: {
            ...(filters.fromDate ? { gte: filters.fromDate } : {}),
            ...(filters.toDate ? { lte: filters.toDate } : {}),
            ...(filters.beforeDate ? { lt: filters.beforeDate } : {}),
          },
        },
      },
      include: reportLineInclude,
      orderBy: [
        { journalEntry: { transactionDate: 'asc' } },
        { journalEntry: { journalNumber: 'asc' } },
        { lineNumber: 'asc' },
      ],
    });
  }

  private async findFiscalPeriod(tenantId: string, fiscalPeriodId: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id: fiscalPeriodId, tenantId },
    });
    if (!period) throw new NotFoundException('Fiscal period not found');
    return period;
  }

  private async resolveAsOfDate(
    tenantId: string,
    query: { asOfDate?: string; fiscalPeriodId?: string },
  ) {
    if (query.asOfDate) return this.endOfDay(query.asOfDate);
    if (query.fiscalPeriodId) {
      const period = await this.findFiscalPeriod(
        tenantId,
        query.fiscalPeriodId,
      );
      return period.endDate;
    }
    return new Date();
  }

  private movementByAccount(lines: ReportLine[]) {
    const map = new Map<string, Prisma.Decimal>();
    for (const line of lines) {
      const current = map.get(line.glAccountId) ?? zero;
      map.set(
        line.glAccountId,
        current.plus(line.baseDebit).minus(line.baseCredit),
      );
    }
    return map;
  }

  private statementAccounts(lines: ReportLine[]) {
    const map = new Map<
      string,
      {
        id: string;
        code: string;
        name: string;
        category: GLAccountCategory;
        normalBalance: NormalBalance;
        cashFlowCategory: CashFlowCategory | null;
        classification?: {
          id: string;
          code: string;
          name: string;
          category: GLAccountCategory;
          cashFlowCategory: CashFlowCategory | null;
        } | null;
        accountGroup?: {
          id: string;
          code: string;
          name: string;
          cashFlowCategory: CashFlowCategory | null;
          classification: {
            id: string;
            code: string;
            name: string;
            category: GLAccountCategory;
            cashFlowCategory: CashFlowCategory | null;
          };
        } | null;
        debit: Prisma.Decimal;
        credit: Prisma.Decimal;
      }
    >();
    for (const line of lines) {
      const current = map.get(line.glAccountId) ?? {
        ...line.glAccount,
        debit: zero,
        credit: zero,
      };
      current.debit = current.debit.plus(line.baseDebit);
      current.credit = current.credit.plus(line.baseCredit);
      map.set(line.glAccountId, current);
    }
    return map;
  }

  private emptyAccountGroups(): Record<GLAccountCategory, AccountGroupRow[]> {
    return {
      [GLAccountCategory.ASSET]: [],
      [GLAccountCategory.LIABILITY]: [],
      [GLAccountCategory.EQUITY]: [],
      [GLAccountCategory.REVENUE]: [],
      [GLAccountCategory.EXPENSE]: [],
    };
  }

  private normalBalanceAmount(
    movement: Prisma.Decimal,
    normalBalance: NormalBalance,
  ) {
    const normal =
      normalBalance === NormalBalance.DEBIT ? movement : movement.negated();
    if (normal.greaterThanOrEqualTo(0)) {
      return normalBalance === NormalBalance.DEBIT
        ? { debit: normal, credit: zero }
        : { debit: zero, credit: normal };
    }
    const opposite = normal.abs();
    return normalBalance === NormalBalance.DEBIT
      ? { debit: zero, credit: opposite }
      : { debit: opposite, credit: zero };
  }

  private sum(lines: ReportLine[], field: 'baseDebit' | 'baseCredit') {
    return lines.reduce(
      (total, line) => total.plus(line[field]),
      new Prisma.Decimal(0),
    );
  }

  private sumMovements(lines: ReportLine[]) {
    return lines.reduce(
      (total, line) => total.plus(this.lineMovement(line)),
      new Prisma.Decimal(0),
    );
  }

  private lineMovement(line: ReportLine) {
    return line.glAccount.normalBalance === NormalBalance.DEBIT
      ? line.baseDebit.minus(line.baseCredit)
      : line.baseCredit.minus(line.baseDebit);
  }

  private accountSummary(account: {
    id: string;
    code: string;
    name: string;
    category: GLAccountCategory;
    normalBalance?: NormalBalance;
    classification?: {
      id: string;
      code: string;
      name: string;
      category: GLAccountCategory;
    } | null;
    accountGroup?: {
      id: string;
      code: string;
      name: string;
      classification: {
        id: string;
        code: string;
        name: string;
        category: GLAccountCategory;
      };
    } | null;
  }) {
    // The account's own classification wins; grouped accounts fall back to their group's.
    const classification = account.classification ??
      account.accountGroup?.classification ?? {
        id: null,
        code: 'UNCLASSIFIED',
        name: 'Unclassified',
        category: account.category,
      };
    // An account with a classification but no group gets an id-less stand-in group named after
    // the classification, so it still lands in the classification → group → account nesting
    // (and every statement total) instead of dropping out. Clients hide it as a placeholder.
    const accountGroup = account.accountGroup
      ? {
          id: account.accountGroup.id,
          code: account.accountGroup.code,
          name: account.accountGroup.name,
        }
      : { id: null, code: classification.code, name: classification.name };
    return {
      id: account.id,
      code: account.code,
      name: account.name,
      category: account.category,
      ...(account.normalBalance
        ? { normalBalance: account.normalBalance }
        : {}),
      classification,
      accountGroup,
      hierarchyPath: [
        account.category,
        classification.name,
        ...(account.accountGroup || !classification.id
          ? [accountGroup.name]
          : []),
        account.name,
      ],
      isLegacyUnclassified: !account.classification && !account.accountGroup,
    };
  }

  private groupRowsByHierarchy<T extends { account: AccountSummary }>(
    rows: T[],
  ) {
    const categories = new Map<
      GLAccountCategory,
      Map<
        string,
        {
          classification: AccountSummary['classification'];
          groups: Map<
            string,
            { accountGroup: AccountSummary['accountGroup']; accounts: T[] }
          >;
        }
      >
    >();

    for (const row of rows) {
      const categoryMap =
        categories.get(row.account.category) ??
        new Map<
          string,
          {
            classification: AccountSummary['classification'];
            groups: Map<
              string,
              { accountGroup: AccountSummary['accountGroup']; accounts: T[] }
            >;
          }
        >();
      const classificationKey =
        row.account.classification.id ?? row.account.classification.code;
      const classificationEntry = categoryMap.get(classificationKey) ?? {
        classification: row.account.classification,
        groups: new Map<
          string,
          { accountGroup: AccountSummary['accountGroup']; accounts: T[] }
        >(),
      };
      const groupKey =
        row.account.accountGroup.id ?? row.account.accountGroup.code;
      const groupEntry = classificationEntry.groups.get(groupKey) ?? {
        accountGroup: row.account.accountGroup,
        accounts: [],
      };
      groupEntry.accounts.push(row);
      classificationEntry.groups.set(groupKey, groupEntry);
      categoryMap.set(classificationKey, classificationEntry);
      categories.set(row.account.category, categoryMap);
    }

    return Object.values(GLAccountCategory).map((category) => ({
      category,
      classifications: Array.from(categories.get(category)?.values() ?? []).map(
        (classificationEntry) => ({
          ...classificationEntry.classification,
          groups: Array.from(classificationEntry.groups.values()).map(
            (groupEntry) => ({
              ...groupEntry.accountGroup,
              accounts: groupEntry.accounts,
            }),
          ),
        }),
      ),
    }));
  }

  private startOfDay(value: string | Date | undefined) {
    if (!value) return undefined;
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
  }

  private endOfDay(value: string | Date | undefined) {
    if (!value) return undefined;
    const date = new Date(value);
    date.setHours(23, 59, 59, 999);
    return date;
  }

  private money(value: Prisma.Decimal | number | string) {
    return new Prisma.Decimal(value).toFixed(2);
  }
}
