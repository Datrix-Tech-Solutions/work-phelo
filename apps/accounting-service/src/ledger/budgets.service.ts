import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import {
  BudgetScope,
  BudgetStatus,
  GLAccountCategory,
  JournalStatus,
  Prisma,
  RecordStatus,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  budgetEndDate,
  dayAfter,
  parseBudgetDate,
  toDateOnly,
} from './budget-period';
import {
  BudgetLineDto,
  CreateBudgetDto,
  QueryBudgetsDto,
  UpdateBudgetDto,
} from './dto/budgets.dto';

const budgetInclude = {
  lines: {
    include: {
      glAccount: {
        select: { id: true, code: true, name: true, category: true },
      },
      costCentre: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.BudgetInclude;

type BudgetWithLines = Prisma.BudgetGetPayload<{
  include: typeof budgetInclude;
}>;

interface NormalizedLine {
  accountId: string;
  costCentreId: string | null;
  amount: number;
}

/** The GL account categories each scope draws its lines from. */
const SCOPE_CATEGORIES: Record<BudgetScope, GLAccountCategory[]> = {
  EXPENSE: [GLAccountCategory.EXPENSE],
  INCOME: [GLAccountCategory.REVENUE],
  BOTH: [GLAccountCategory.EXPENSE, GLAccountCategory.REVENUE],
};

// Same basis as the income statement: reversed journals stay in so their reversal nets them out.
const ACTUAL_JOURNAL_STATUSES = [JournalStatus.POSTED, JournalStatus.REVERSED];

const zero = new Prisma.Decimal(0);

/** A repeating budget's next draft appears this many days before the new period starts. */
const ROLLOVER_LEAD_DAYS = 7;
/** Most periods one rollover run will create for a single series (catch-up after downtime). */
const ROLLOVER_MAX_PER_SERIES = 12;
/** Most periods the history endpoint returns. */
const HISTORY_LIMIT = 24;
/** Periods the comparison covers when the caller does not say. */
const COMPARISON_DEFAULT_PERIODS = 6;

const DAY_MS = 86_400_000;

export interface BudgetRolloverResult {
  created: number;
  failed: number;
}

@Injectable()
export class BudgetsService {
  private readonly logger = new Logger(BudgetsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * One row per budget: a repeating budget shows only its current period (the latest that has
   * started), the rest are in its history. The status filter applies to that row.
   */
  async list(
    tenantId: string,
    query: QueryBudgetsDto,
    today: Date = new Date(),
  ) {
    const budgets = await this.prisma.budget.findMany({
      where: {
        tenantId,
        ...(query.search
          ? { name: { contains: query.search, mode: 'insensitive' } }
          : {}),
      },
      include: budgetInclude,
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    });
    return this.currentPeriods(budgets, today)
      .filter((budget) => !query.status || budget.status === query.status)
      .map((budget) => this.toBudget(budget));
  }

  /** Collapses each series to its current period; one-off budgets pass through. */
  private currentPeriods(budgets: BudgetWithLines[], today: Date) {
    const result: BudgetWithLines[] = [];
    const series = new Map<string, BudgetWithLines[]>();
    for (const budget of budgets) {
      if (!budget.seriesId) {
        result.push(budget);
        continue;
      }
      series.set(budget.seriesId, [
        ...(series.get(budget.seriesId) ?? []),
        budget,
      ]);
    }
    for (const periods of series.values()) {
      const byStart = [...periods].sort(
        (a, b) => b.startDate.getTime() - a.startDate.getTime(),
      );
      result.push(
        byStart.find((p) => p.startDate.getTime() <= today.getTime()) ??
          byStart[byStart.length - 1],
      );
    }
    return result.sort(
      (a, b) =>
        b.startDate.getTime() - a.startDate.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  async get(tenantId: string, budgetId: string) {
    const budget = await this.getOrThrow(tenantId, budgetId);
    const previous = budget.seriesId
      ? await this.prisma.budget.findFirst({
          where: {
            tenantId,
            seriesId: budget.seriesId,
            startDate: { lt: budget.startDate },
          },
          orderBy: { startDate: 'desc' },
        })
      : null;
    // The previous period's window read for *this* budget's lines, so a line added since still
    // has something to compare with.
    const previousActuals = previous
      ? await this.actuals(tenantId, {
          ...budget,
          startDate: previous.startDate,
          endDate: previous.endDate,
        })
      : null;
    return this.toDetail(
      budget,
      await this.actuals(tenantId, budget),
      previousActuals,
    );
  }

  /**
   * The budget's last `periods` periods (oldest first, ending at this one) side by side: one row
   * per account / cost centre that any of them budgeted, with a budgeted and actual cell per
   * period. A period that did not budget the line has null cells.
   */
  async comparison(
    tenantId: string,
    budgetId: string,
    periods: number = COMPARISON_DEFAULT_PERIODS,
  ) {
    const budget = await this.getOrThrow(tenantId, budgetId);
    const found = budget.seriesId
      ? await this.prisma.budget.findMany({
          where: {
            tenantId,
            seriesId: budget.seriesId,
            startDate: { lte: budget.startDate },
          },
          include: budgetInclude,
          orderBy: { startDate: 'desc' },
          take: periods,
        })
      : [budget];
    const ordered = [...found].reverse();
    const actuals = await Promise.all(
      ordered.map((period) => this.actuals(tenantId, period)),
    );

    type Cell = { budgeted: number; actual: number | null } | null;
    const rows = new Map<
      string,
      {
        accountId: string;
        accountCode: string;
        accountName: string;
        category: GLAccountCategory;
        costCentreId: string | null;
        costCentreCode: string | null;
        costCentreName: string | null;
        cells: Cell[];
      }
    >();
    ordered.forEach((period, index) => {
      for (const line of period.lines) {
        const key = this.lineKey(line);
        const row = rows.get(key) ?? {
          accountId: line.glAccountId,
          accountCode: line.glAccount.code,
          accountName: line.glAccount.name,
          category: line.glAccount.category,
          costCentreId: line.costCentreId,
          costCentreCode: line.costCentre?.code ?? null,
          costCentreName: line.costCentre?.name ?? null,
          cells: ordered.map((): Cell => null),
        };
        row.cells[index] = {
          budgeted: line.amount.toNumber(),
          actual: actuals[index].get(key) ?? null,
        };
        rows.set(key, row);
      }
    });

    return {
      currency: budget.currency,
      scope: budget.scope,
      periods: ordered.map((period) => ({
        id: period.id,
        startDate: toDateOnly(period.startDate),
        endDate: toDateOnly(period.endDate),
        status: period.status,
      })),
      rows: [...rows.values()].sort(
        (a, b) =>
          a.accountCode.localeCompare(b.accountCode) ||
          (a.costCentreCode ?? '').localeCompare(b.costCentreCode ?? ''),
      ),
    };
  }

  /** Every period of the budget's series (just itself for a one-off budget), newest first. */
  async history(tenantId: string, budgetId: string) {
    const budget = await this.getOrThrow(tenantId, budgetId);
    const periods = budget.seriesId
      ? await this.prisma.budget.findMany({
          where: { tenantId, seriesId: budget.seriesId },
          include: budgetInclude,
          orderBy: { startDate: 'desc' },
          take: HISTORY_LIMIT,
        })
      : [budget];
    return Promise.all(
      periods.map(async (period) => {
        const actuals = await this.actuals(tenantId, period);
        let incomeActual = zero;
        let expenseActual = zero;
        for (const line of period.lines) {
          const actual = new Prisma.Decimal(
            actuals.get(this.lineKey(line)) ?? 0,
          );
          if (line.glAccount.category === GLAccountCategory.REVENUE) {
            incomeActual = incomeActual.plus(actual);
          } else {
            expenseActual = expenseActual.plus(actual);
          }
        }
        const summary = this.toBudget(period);
        return {
          id: period.id,
          startDate: summary.startDate,
          endDate: summary.endDate,
          status: period.status,
          incomeBudgeted: summary.incomeBudgeted,
          incomeActual: incomeActual.toDecimalPlaces(2).toNumber(),
          expenseBudgeted: summary.expenseBudgeted,
          expenseActual: expenseActual.toDecimalPlaces(2).toNumber(),
        };
      }),
    );
  }

  async create(user: RequestUser, dto: CreateBudgetDto) {
    const config = await this.prisma.accountingTenantConfig.findUnique({
      where: { tenantId: user.tenantId },
    });
    if (!config) {
      throw new BadRequestException(
        'Accounting tenant configuration is required before creating budgets',
      );
    }

    const startDate = this.parseStart(dto.startDate);
    const lines = this.normalizeLines(dto.lines);
    await this.validateLines(user.tenantId, dto.scope, lines);

    const budgetId = await this.prisma.$transaction(async (tx) => {
      const id = randomUUID();
      const budget = await tx.budget.create({
        data: {
          id,
          tenantId: user.tenantId,
          name: dto.name,
          period: dto.period,
          scope: dto.scope,
          startDate,
          endDate: budgetEndDate(dto.period, startDate),
          currency: config.baseCurrency,
          repeats: dto.repeats ?? false,
          seriesId: dto.repeats ? id : null,
          createdByUserId: user.id,
          updatedByUserId: user.id,
        },
      });
      await tx.budgetLine.createMany({
        data: this.lineRows(user.tenantId, budget.id, lines),
      });
      return budget.id;
    });

    await this.recordAudit(user, 'BUDGET_CREATED', budgetId, {
      name: dto.name,
      lines: lines.length,
    });
    return this.get(user.tenantId, budgetId);
  }

  async update(user: RequestUser, budgetId: string, dto: UpdateBudgetDto) {
    const existing = await this.getOrThrow(user.tenantId, budgetId);
    if (existing.status === BudgetStatus.CLOSED) {
      throw new ConflictException('A closed budget cannot be edited');
    }

    const period = dto.period ?? existing.period;
    const scope = dto.scope ?? existing.scope;
    const startDate = dto.startDate
      ? this.parseStart(dto.startDate)
      : existing.startDate;
    if (
      existing.seriesId &&
      (period !== existing.period ||
        startDate.getTime() !== existing.startDate.getTime())
    ) {
      const periods = await this.prisma.budget.count({
        where: { tenantId: user.tenantId, seriesId: existing.seriesId },
      });
      if (periods > 1) {
        throw new ConflictException(
          'The period and start date cannot change once a repeating budget has more than one period',
        );
      }
    }
    const lines = dto.lines
      ? this.normalizeLines(dto.lines)
      : existing.lines.map((line) => ({
          accountId: line.glAccountId,
          costCentreId: line.costCentreId,
          amount: Number(line.amount.toString()),
        }));

    // Accounts / cost centres the budget already uses stay valid even if deactivated since —
    // otherwise an unrelated edit would be blocked by an old line.
    await this.validateLines(user.tenantId, scope, lines, {
      accountIds: new Set(existing.lines.map((l) => l.glAccountId)),
      costCentreIds: new Set(
        existing.lines.flatMap((l) => (l.costCentreId ? [l.costCentreId] : [])),
      ),
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.budget.update({
        where: { id_tenantId: { id: budgetId, tenantId: user.tenantId } },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          period,
          scope,
          startDate,
          endDate: budgetEndDate(period, startDate),
          updatedByUserId: user.id,
          ...(dto.repeats !== undefined
            ? {
                repeats: dto.repeats,
                seriesId: existing.seriesId ?? (dto.repeats ? budgetId : null),
              }
            : {}),
        },
      });
      // The switch is shared by the whole series.
      if (dto.repeats !== undefined && existing.seriesId) {
        await tx.budget.updateMany({
          where: { tenantId: user.tenantId, seriesId: existing.seriesId },
          data: { repeats: dto.repeats },
        });
      }
      if (dto.lines) {
        await tx.budgetLine.deleteMany({
          where: { tenantId: user.tenantId, budgetId },
        });
        await tx.budgetLine.createMany({
          data: this.lineRows(user.tenantId, budgetId, lines),
        });
      }
    });

    await this.recordAudit(user, 'BUDGET_UPDATED', budgetId, {
      fields: Object.keys(dto),
    });
    return this.get(user.tenantId, budgetId);
  }

  async activate(user: RequestUser, budgetId: string) {
    return this.transition(
      user,
      budgetId,
      BudgetStatus.DRAFT,
      BudgetStatus.ACTIVE,
      'BUDGET_ACTIVATED',
      'Only a draft budget can be activated',
    );
  }

  async close(user: RequestUser, budgetId: string) {
    return this.transition(
      user,
      budgetId,
      BudgetStatus.ACTIVE,
      BudgetStatus.CLOSED,
      'BUDGET_CLOSED',
      'Only an active budget can be closed',
    );
  }

  async remove(user: RequestUser, budgetId: string) {
    const budget = await this.getOrThrow(user.tenantId, budgetId);
    if (budget.status !== BudgetStatus.DRAFT) {
      throw new ConflictException('Only a draft budget can be deleted');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.budget.delete({
        where: { id_tenantId: { id: budgetId, tenantId: user.tenantId } },
      });
      // Removing the newest period of a repeating budget means "stop here" — otherwise the next
      // rollover run would simply create it again.
      if (budget.seriesId && budget.repeats) {
        const later = await tx.budget.findFirst({
          where: {
            tenantId: user.tenantId,
            seriesId: budget.seriesId,
            startDate: { gt: budget.startDate },
          },
        });
        if (!later) {
          await tx.budget.updateMany({
            where: { tenantId: user.tenantId, seriesId: budget.seriesId },
            data: { repeats: false },
          });
        }
      }
    });
    await this.recordAudit(user, 'BUDGET_DELETED', budgetId, {
      name: budget.name,
    });
  }

  /**
   * Creates the next draft for every repeating series whose new period starts within
   * ROLLOVER_LEAD_DAYS — same name, scope and lines as the latest period. Catches up on periods
   * missed while the service was down. A failing series is logged and skipped so it never blocks
   * the others, and the unique (series, start date) rule makes overlapping runs harmless.
   */
  async rolloverDue(today: Date = new Date()): Promise<BudgetRolloverResult> {
    const result: BudgetRolloverResult = { created: 0, failed: 0 };
    const latestPeriods = await this.prisma.budget.findMany({
      where: { repeats: true, seriesId: { not: null } },
      orderBy: { startDate: 'desc' },
      distinct: ['tenantId', 'seriesId'],
      include: budgetInclude,
    });
    for (const latest of latestPeriods) {
      try {
        result.created += await this.rolloverSeries(latest, today);
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          `Budget rollover failed for series ${latest.seriesId}`,
          error,
        );
      }
    }
    return result;
  }

  private async rolloverSeries(latest: BudgetWithLines, today: Date) {
    const config = await this.prisma.accountingTenantConfig.findUnique({
      where: { tenantId: latest.tenantId },
    });
    if (!config || !latest.seriesId) return 0;

    const horizon = today.getTime() + ROLLOVER_LEAD_DAYS * DAY_MS;
    let endDate = latest.endDate;
    let created = 0;
    while (created < ROLLOVER_MAX_PER_SERIES) {
      const startDate = dayAfter(endDate);
      if (startDate.getTime() > horizon) break;
      const nextEnd = budgetEndDate(latest.period, startDate);
      try {
        const nextId = await this.prisma.$transaction(async (tx) => {
          const next = await tx.budget.create({
            data: {
              tenantId: latest.tenantId,
              name: latest.name,
              period: latest.period,
              scope: latest.scope,
              startDate,
              endDate: nextEnd,
              currency: config.baseCurrency,
              repeats: true,
              seriesId: latest.seriesId,
              createdByUserId: latest.createdByUserId,
              updatedByUserId: latest.updatedByUserId,
            },
          });
          await tx.budgetLine.createMany({
            data: latest.lines.map((line) => ({
              tenantId: latest.tenantId,
              budgetId: next.id,
              glAccountId: line.glAccountId,
              costCentreId: line.costCentreId,
              amount: line.amount,
            })),
          });
          return next.id;
        });
        await this.recordAuditAs(
          latest.tenantId,
          latest.createdByUserId,
          'BUDGET_AUTO_CREATED',
          nextId,
          {
            systemGenerated: true,
            seriesId: latest.seriesId,
            startDate: toDateOnly(startDate),
          },
        );
      } catch (error) {
        // Another run (or a replica) already created this period — nothing left to do here.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          break;
        }
        throw error;
      }
      endDate = nextEnd;
      created += 1;
    }
    return created;
  }

  private async transition(
    user: RequestUser,
    budgetId: string,
    from: BudgetStatus,
    to: BudgetStatus,
    action: string,
    conflictMessage: string,
  ) {
    const budget = await this.getOrThrow(user.tenantId, budgetId);
    if (budget.status !== from) throw new ConflictException(conflictMessage);

    // Guarded on the current status so two concurrent requests cannot both win.
    const claimed = await this.prisma.budget.updateMany({
      where: { id: budgetId, tenantId: user.tenantId, status: from },
      data: {
        status: to,
        updatedByUserId: user.id,
        ...(to === BudgetStatus.ACTIVE ? { activatedAt: new Date() } : {}),
        ...(to === BudgetStatus.CLOSED ? { closedAt: new Date() } : {}),
      },
    });
    if (claimed.count !== 1) throw new ConflictException(conflictMessage);

    await this.recordAudit(user, action, budgetId, { from, to });
    return this.get(user.tenantId, budgetId);
  }

  private async getOrThrow(tenantId: string, budgetId: string) {
    const budget = await this.prisma.budget.findFirst({
      where: { id: budgetId, tenantId },
      include: budgetInclude,
    });
    if (!budget) throw new NotFoundException('Budget not found');
    return budget;
  }

  private parseStart(value: string) {
    const date = parseBudgetDate(value);
    if (!date) throw new BadRequestException('startDate is not a valid date');
    return date;
  }

  private normalizeLines(lines: BudgetLineDto[]): NormalizedLine[] {
    return lines.map((line) => ({
      accountId: line.accountId,
      costCentreId: line.costCentreId ?? null,
      amount: line.amount,
    }));
  }

  private lineRows(
    tenantId: string,
    budgetId: string,
    lines: NormalizedLine[],
  ): Prisma.BudgetLineCreateManyInput[] {
    return lines.map((line) => ({
      tenantId,
      budgetId,
      glAccountId: line.accountId,
      costCentreId: line.costCentreId,
      amount: new Prisma.Decimal(line.amount),
    }));
  }

  /**
   * A line must sit on an active leaf posting account whose category fits the budget scope,
   * and any cost centre must be active. An account is either one company-wide line or split
   * across cost centres — never both, and never the same cost centre twice. `existing` names
   * accounts / cost centres already on the budget, which are exempt from the active check.
   */
  private async validateLines(
    tenantId: string,
    scope: BudgetScope,
    lines: NormalizedLine[],
    existing?: { accountIds: Set<string>; costCentreIds: Set<string> },
  ) {
    if (lines.length === 0) {
      throw new BadRequestException('A budget needs at least one line');
    }
    const seen = new Set<string>();
    for (const line of lines) {
      const key = `${line.accountId}:${line.costCentreId ?? ''}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          'A budget cannot list the same account and cost centre twice',
        );
      }
      seen.add(key);
    }

    const accountIds = [...new Set(lines.map((l) => l.accountId))];
    const costCentreIds = [
      ...new Set(
        lines.flatMap((l) => (l.costCentreId ? [l.costCentreId] : [])),
      ),
    ];
    const [accounts, costCentres] = await Promise.all([
      this.prisma.gLAccount.findMany({
        where: { tenantId, id: { in: accountIds } },
        include: { _count: { select: { childAccounts: true } } },
      }),
      costCentreIds.length
        ? this.prisma.costCentre.findMany({
            where: { tenantId, id: { in: costCentreIds } },
          })
        : Promise.resolve([]),
    ]);

    if (accounts.length !== accountIds.length) {
      throw new BadRequestException(
        'One or more GL accounts do not belong to this tenant',
      );
    }
    const categories = SCOPE_CATEGORIES[scope];
    for (const account of accounts) {
      const label = `${account.code} – ${account.name}`;
      if (!account.allowPosting || account._count.childAccounts > 0) {
        throw new BadRequestException(
          `${label} is not a posting account — budget its leaf accounts instead`,
        );
      }
      if (
        account.status !== RecordStatus.ACTIVE &&
        !existing?.accountIds.has(account.id)
      ) {
        throw new BadRequestException(`${label} is inactive`);
      }
      if (!categories.includes(account.category)) {
        throw new BadRequestException(
          `${label} is a ${account.category.toLowerCase()} account and does not fit an ${scope.toLowerCase()} budget`,
        );
      }
    }

    if (costCentres.length !== costCentreIds.length) {
      throw new BadRequestException(
        'One or more cost centres do not belong to this tenant',
      );
    }
    for (const costCentre of costCentres) {
      if (
        costCentre.status !== RecordStatus.ACTIVE &&
        !existing?.costCentreIds.has(costCentre.id)
      ) {
        throw new BadRequestException(
          `Cost centre ${costCentre.code} – ${costCentre.name} is inactive`,
        );
      }
    }

    const labels = new Map(
      accounts.map((a) => [a.id, `${a.code} – ${a.name}`]),
    );
    const byAccount = new Map<string, NormalizedLine[]>();
    for (const line of lines) {
      byAccount.set(line.accountId, [
        ...(byAccount.get(line.accountId) ?? []),
        line,
      ]);
    }
    for (const [accountId, group] of byAccount) {
      if (group.length > 1 && group.some((l) => l.costCentreId === null)) {
        throw new BadRequestException(
          `${labels.get(accountId)}: give every line a cost centre, or keep a single company-wide line`,
        );
      }
    }
  }

  /**
   * Posted activity inside the budget window per account and cost centre, in base currency.
   * A cost-centre line reads only that cost centre; a company-wide line reads the account's
   * activity across all cost centres. Null when nothing has posted yet.
   */
  private async actuals(tenantId: string, budget: BudgetWithLines) {
    const result = new Map<string, number | null>();
    const accountIds = [...new Set(budget.lines.map((l) => l.glAccountId))];
    const rows = accountIds.length
      ? await this.prisma.journalLine.groupBy({
          by: ['glAccountId', 'costCentreId'],
          where: {
            tenantId,
            glAccountId: { in: accountIds },
            journalEntry: {
              tenantId,
              status: { in: ACTUAL_JOURNAL_STATUSES },
              transactionDate: {
                gte: budget.startDate,
                lt: dayAfter(budget.endDate),
              },
            },
          },
          _sum: { baseDebit: true, baseCredit: true },
        })
      : [];

    for (const line of budget.lines) {
      const matching = rows.filter(
        (row) =>
          row.glAccountId === line.glAccountId &&
          (line.costCentreId === null ||
            row.costCentreId === line.costCentreId),
      );
      let debit = zero;
      let credit = zero;
      for (const row of matching) {
        debit = debit.plus(row._sum.baseDebit ?? zero);
        credit = credit.plus(row._sum.baseCredit ?? zero);
      }
      const actual =
        line.glAccount.category === GLAccountCategory.REVENUE
          ? credit.minus(debit)
          : debit.minus(credit);
      result.set(
        this.lineKey(line),
        matching.length ? actual.toDecimalPlaces(2).toNumber() : null,
      );
    }
    return result;
  }

  private lineKey(line: { glAccountId: string; costCentreId: string | null }) {
    return `${line.glAccountId}:${line.costCentreId ?? ''}`;
  }

  private toBudget(budget: BudgetWithLines) {
    let income = zero;
    let expense = zero;
    for (const line of budget.lines) {
      if (line.glAccount.category === GLAccountCategory.REVENUE) {
        income = income.plus(line.amount);
      } else {
        expense = expense.plus(line.amount);
      }
    }
    return {
      id: budget.id,
      name: budget.name,
      period: budget.period,
      scope: budget.scope,
      startDate: toDateOnly(budget.startDate),
      endDate: toDateOnly(budget.endDate),
      currency: budget.currency,
      incomeBudgeted: income.toNumber(),
      expenseBudgeted: expense.toNumber(),
      netAmount: income.minus(expense).toNumber(),
      status: budget.status,
      repeats: budget.repeats,
      seriesId: budget.seriesId ?? null,
      createdAt: budget.createdAt,
      updatedAt: budget.updatedAt,
    };
  }

  private toDetail(
    budget: BudgetWithLines,
    actuals: Map<string, number | null>,
    previousActuals: Map<string, number | null> | null = null,
  ) {
    const lines = [...budget.lines]
      .sort(
        (a, b) =>
          a.glAccount.code.localeCompare(b.glAccount.code) ||
          (a.costCentre?.code ?? '').localeCompare(b.costCentre?.code ?? ''),
      )
      .map((line) => ({
        accountId: line.glAccountId,
        accountCode: line.glAccount.code,
        accountName: line.glAccount.name,
        category: line.glAccount.category,
        costCentreId: line.costCentreId,
        costCentreCode: line.costCentre?.code ?? null,
        costCentreName: line.costCentre?.name ?? null,
        budgeted: line.amount.toNumber(),
        actual: actuals.get(this.lineKey(line)) ?? null,
        previousActual: previousActuals?.get(this.lineKey(line)) ?? null,
      }));
    return { ...this.toBudget(budget), lines };
  }

  private async recordAudit(
    user: RequestUser,
    action: string,
    entityId: string,
    changedFields: unknown,
  ) {
    await this.recordAuditAs(
      user.tenantId,
      user.id,
      action,
      entityId,
      changedFields,
    );
  }

  private async recordAuditAs(
    tenantId: string,
    actorUserId: string,
    action: string,
    entityId: string,
    changedFields: unknown,
  ) {
    await this.prisma.accountingAuditLog.create({
      data: {
        tenantId,
        actorUserId,
        action,
        entityType: 'Budget',
        entityId,
        changedFields: JSON.parse(
          JSON.stringify(changedFields ?? {}),
        ) as Prisma.InputJsonValue,
      },
    });
  }
}
