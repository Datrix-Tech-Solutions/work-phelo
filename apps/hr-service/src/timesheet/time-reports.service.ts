import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { TimeSubmissionStatus } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { timeAccess } from './time-access';
import { CostLine, CostTally, costOfTime } from './time-costs';
import { TimeReportQueryDto } from './dto/time-approval.dto';
import { toDayKey, toDbDate } from './time-days';

/** The longest stretch a report may cover. */
const MAX_REPORT_DAYS = 731;
const DAY_MS = 86_400_000;

const monthOf = (date: Date) => toDayKey(date).slice(0, 7);

export interface PersonProject {
  employeeId: string;
  name: string;
  minutes: number;
  byProject: Record<string, number>;
  /** Left out unless the caller has Manage Payroll. */
  cost?: CostLine[];
  costIncomplete?: boolean;
}

export interface ProjectRow {
  programmeId: string;
  name: string;
  minutes: number;
  /** Left out unless the caller sees the finances, or manages the project. */
  cost?: CostLine[];
  costIncomplete?: boolean;
}

/**
 * Reports on approved time only. Cost is each person's current basic salary spread over the approved
 * time they worked in the month. A figure the caller isn't allowed is left out of the response, not
 * hidden by the page, so exports can't carry it either.
 */
@Injectable()
export class TimeReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The approved time the caller may see, in the dates asked for. */
  private async approvedTime(
    tenantId: string,
    user: RequestUser,
    query: TimeReportQueryDto,
  ) {
    const days =
      (toDbDate(query.to).getTime() - toDbDate(query.from).getTime()) / DAY_MS;
    if (days < 0) throw new BadRequestException('to must not be before from');
    if (days > MAX_REPORT_DAYS) {
      throw new BadRequestException('Choose a shorter stretch of time');
    }

    // Everyone's with the permission, otherwise your own and that on projects you manage.
    const everything = timeAccess.seeAllTime(user);
    const actor = everything
      ? null
      : await this.prisma.employee.findFirst({
          where: { tenantId, userId: user.id },
          select: { id: true },
        });
    if (!everything && !actor) return { logs: [], actorId: null };
    const actorId = actor?.id ?? null;
    const visible = actorId
      ? { OR: [{ employeeId: actorId }, { programme: { managerId: actorId } }] }
      : {};

    const logs = await this.prisma.timeLog.findMany({
      where: {
        tenantId,
        ...visible,
        date: { gte: toDbDate(query.from), lte: toDbDate(query.to) },
        submission: {
          is: { submission: { status: TimeSubmissionStatus.APPROVED } },
        },
      },
      select: {
        employeeId: true,
        programmeId: true,
        date: true,
        startMinute: true,
        endMinute: true,
        employee: { select: { firstName: true, lastName: true } },
        programme: { select: { name: true, managerId: true } },
      },
    });
    return { logs, actorId };
  }

  /**
   * What each person's time costs: their salary and currency, and all the approved time they worked in
   * each month, on any project, which the salary is spread over.
   */
  private async costing(
    tenantId: string,
    employeeIds: string[],
    query: TimeReportQueryDto,
  ) {
    const from = toDbDate(`${query.from.slice(0, 7)}-01`);
    const toMonth = toDbDate(query.to);
    const to = new Date(
      Date.UTC(toMonth.getUTCFullYear(), toMonth.getUTCMonth() + 1, 0),
    );
    const [worked, employees] = await Promise.all([
      this.prisma.timeLog.findMany({
        where: {
          tenantId,
          employeeId: { in: employeeIds },
          date: { gte: from, lte: to },
          submission: {
            is: { submission: { status: TimeSubmissionStatus.APPROVED } },
          },
        },
        select: {
          employeeId: true,
          date: true,
          startMinute: true,
          endMinute: true,
        },
      }),
      this.prisma.employee.findMany({
        where: { tenantId, id: { in: employeeIds } },
        select: {
          id: true,
          basicSalary: true,
          payrollGroup: {
            select: { configuration: { select: { currency: true } } },
          },
        },
      }),
    ]);

    const monthMinutes = new Map<string, number>();
    for (const log of worked) {
      const key = `${log.employeeId}|${monthOf(log.date)}`;
      monthMinutes.set(
        key,
        (monthMinutes.get(key) ?? 0) + log.endMinute - log.startMinute,
      );
    }
    const pay = new Map(
      employees.map((e) => [
        e.id,
        {
          salary: Number(e.basicSalary),
          currency: e.payrollGroup?.configuration.currency ?? null,
        },
      ]),
    );

    /** What this stretch of one person's time cost, and in which currency. */
    return (log: {
      employeeId: string;
      date: Date;
      startMinute: number;
      endMinute: number;
    }) => {
      const person = pay.get(log.employeeId);
      const total =
        monthMinutes.get(`${log.employeeId}|${monthOf(log.date)}`) ?? 0;
      return {
        currency: person?.currency ?? null,
        amount: person
          ? costOfTime(person.salary, log.endMinute - log.startMinute, total)
          : 0,
      };
    };
  }

  /** Approved hours of each person, by project, and with Manage Payroll what they cost. */
  async byUser(tenantId: string, user: RequestUser, query: TimeReportQueryDto) {
    const { logs } = await this.approvedTime(tenantId, user, query);
    const withCost = timeAccess.seePayrollCost(user) && logs.length > 0;
    const costOf = withCost
      ? await this.costing(
          tenantId,
          [...new Set(logs.map((l) => l.employeeId))],
          query,
        )
      : null;

    const projects = new Map<string, string>();
    const people = new Map<string, PersonProject & { tally?: CostTally }>();
    for (const log of logs) {
      const minutes = log.endMinute - log.startMinute;
      projects.set(log.programmeId, log.programme.name);
      let person = people.get(log.employeeId);
      if (!person) {
        person = {
          employeeId: log.employeeId,
          name: `${log.employee.firstName} ${log.employee.lastName}`.trim(),
          minutes: 0,
          byProject: {},
          tally: costOf ? new CostTally() : undefined,
        };
        people.set(log.employeeId, person);
      }
      person.minutes += minutes;
      person.byProject[log.programmeId] =
        (person.byProject[log.programmeId] ?? 0) + minutes;
      if (costOf && person.tally) {
        const cost = costOf(log);
        person.tally.add(cost.currency, cost.amount);
      }
    }

    return {
      projects: [...projects.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      people: [...people.values()]
        .map(
          ({ tally, ...person }): PersonProject =>
            tally
              ? {
                  ...person,
                  cost: tally.lines(),
                  costIncomplete: tally.incomplete,
                }
              : person,
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Approved hours on each project, and its cost where the caller may see money. */
  async byProject(
    tenantId: string,
    user: RequestUser,
    query: TimeReportQueryDto,
  ) {
    const { logs, actorId } = await this.approvedTime(tenantId, user, query);
    // Managers see the money of their own projects, everyone else needs the finances permission.
    const seesCost = (managerId: string | null) =>
      timeAccess.seeFinances(user) || (!!actorId && managerId === actorId);
    const costed = logs.filter((l) => seesCost(l.programme.managerId));
    const costOf = costed.length
      ? await this.costing(
          tenantId,
          [...new Set(costed.map((l) => l.employeeId))],
          query,
        )
      : null;

    const rows = new Map<string, ProjectRow & { tally?: CostTally }>();
    for (const log of logs) {
      let row = rows.get(log.programmeId);
      if (!row) {
        row = {
          programmeId: log.programmeId,
          name: log.programme.name,
          minutes: 0,
          tally:
            costOf && seesCost(log.programme.managerId)
              ? new CostTally()
              : undefined,
        };
        rows.set(log.programmeId, row);
      }
      row.minutes += log.endMinute - log.startMinute;
      if (costOf && row.tally) {
        const cost = costOf(log);
        row.tally.add(cost.currency, cost.amount);
      }
    }
    return [...rows.values()]
      .map(
        ({ tally, ...row }): ProjectRow =>
          tally
            ? { ...row, cost: tally.lines(), costIncomplete: tally.incomplete }
            : row,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
