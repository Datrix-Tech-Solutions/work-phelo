import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { Prisma, TimeLog } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { timeAccess } from './time-access';
import { activityNameKey } from './time-programmes.service';
import {
  ListTimeEntriesQueryDto,
  SaveTimeEntriesDto,
  TimeEntryDto,
} from './dto/time-entry.dto';
import {
  holdPeoplesTime,
  toDayKey,
  toDbDate,
  toMinutes,
  toTime,
} from './time-days';

export interface TimeTotal {
  programmeId: string;
  employeeId: string;
  activity: string;
  minutes: number;
  entries: number;
}

const WITH_ACTIVITY = {
  activity: { select: { name: true } },
  submission: { select: { submission: { select: { status: true } } } },
} satisfies Prisma.TimeLogInclude;

type LogWithActivity = TimeLog & {
  activity: { name: string };
  submission: { submission: { status: string } } | null;
};

const serialize = (log: LogWithActivity) => ({
  id: log.id,
  employeeId: log.employeeId,
  programmeId: log.programmeId,
  activity: log.activity.name,
  date: toDayKey(log.date),
  startTime: toTime(log.startMinute),
  endTime: toTime(log.endMinute),
  createdAt: log.createdAt.toISOString(),
  /** Set while the time is waiting for approval or approved, when it can't be changed. */
  approval: log.submission?.submission.status ?? null,
});

/**
 * Saving a day takes a few round trips for each entry, so a day of many entries on a distant database
 * can outlast Prisma's 5 seconds, which fails it as a plain database error.
 */
const SAVE_TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

type Span = { startMinute: number; endMinute: number };
const overlap = (a: Span, b: Span) =>
  a.startMinute < b.endMinute && b.startMinute < a.endMinute;

/** Logged time. People log their own; seeing others' takes a permission or managing the programme. */
@Injectable()
export class TimeEntriesService {
  constructor(private readonly prisma: PrismaService) {}

  private async actorEmployeeId(tenantId: string, user: RequestUser) {
    const employee = await this.prisma.employee.findFirst({
      where: { tenantId, userId: user.id },
      select: { id: true },
    });
    return employee?.id ?? null;
  }

  /**
   * Whose time the caller may see: with the permission everyone's, otherwise their own and that on
   * programmes they manage. Null when they may see none.
   */
  private async visibility(tenantId: string, user: RequestUser) {
    if (timeAccess.seeAllTime(user)) return { everything: true as const };
    const actorId = await this.actorEmployeeId(tenantId, user);
    return actorId ? { everything: false as const, actorId } : null;
  }

  async findAll(
    tenantId: string,
    user: RequestUser,
    query: ListTimeEntriesQueryDto = {},
  ) {
    const visible = await this.visibility(tenantId, user);
    if (!visible) return [];
    const { from, to, programmeId, employeeId, latest } = query;
    const logs = await this.prisma.timeLog.findMany({
      where: {
        tenantId,
        ...(visible.everything
          ? {}
          : {
              OR: [
                { employeeId: visible.actorId },
                { programme: { managerId: visible.actorId } },
              ],
            }),
        programmeId,
        employeeId,
        ...(from || to
          ? {
              date: {
                gte: from ? toDbDate(from) : undefined,
                lte: to ? toDbDate(to) : undefined,
              },
            }
          : {}),
      },
      include: WITH_ACTIVITY,
      orderBy: latest
        ? { createdAt: 'desc' }
        : [{ date: 'asc' }, { startMinute: 'asc' }],
      take: latest,
    });
    return logs.map(serialize);
  }

  /** All the time visible to the caller, added up by programme, person and activity. */
  async totals(tenantId: string, user: RequestUser) {
    const visible = await this.visibility(tenantId, user);
    if (!visible) return [];
    const own = visible.everything
      ? Prisma.empty
      : Prisma.sql`AND (l."employeeId" = ${visible.actorId} OR p."managerId" = ${visible.actorId})`;
    return this.prisma.$queryRaw<TimeTotal[]>`
      SELECT l."programmeId", l."employeeId", a."name" AS "activity",
             SUM(l."endMinute" - l."startMinute")::int AS "minutes",
             COUNT(*)::int AS "entries"
      FROM "hr"."TimeLog" l
      JOIN "hr"."TimeProgramme" p ON p."id" = l."programmeId"
      JOIN "hr"."TimeProgrammeActivity" a ON a."id" = l."activityId"
      WHERE l."tenantId" = ${tenantId} ${own}
      GROUP BY l."programmeId", l."employeeId", a."name"`;
  }

  /**
   * Saves a day of the caller's own time, all of it or none: adds the entries, and puts them in place
   * of any listed in `replaces`.
   */
  async save(tenantId: string, user: RequestUser, dto: SaveTimeEntriesDto) {
    const employeeId = await this.actorEmployeeId(tenantId, user);
    if (!employeeId) {
      throw new ForbiddenException(
        'Your account isn’t linked to an employee record, so time can’t be logged',
      );
    }
    const replaceIds = [...new Set(dto.replaces ?? [])];
    const keptIds = dto.entries.flatMap((e) => (e.id ? [e.id] : []));
    if (
      new Set(keptIds).size !== keptIds.length ||
      keptIds.some((id) => !replaceIds.includes(id))
    ) {
      throw new BadRequestException(
        'An entry being changed must be listed once, among those replaced',
      );
    }

    const rows = dto.entries.map((entry) => ({
      ...entry,
      startMinute: toMinutes(entry.startTime),
      endMinute: toMinutes(entry.endTime),
    }));
    if (rows.some((row) => row.endMinute <= row.startMinute)) {
      throw new BadRequestException('Each end time must be after its start');
    }
    if (rows.some((row, i) => rows.slice(i + 1).some((o) => overlap(row, o)))) {
      throw new BadRequestException('Two entries cover the same time');
    }

    return this.prisma.$transaction(async (tx) => {
      await holdPeoplesTime(tx, tenantId, [employeeId]);

      const replaced = await tx.timeLog.findMany({
        where: { tenantId, employeeId, id: { in: replaceIds } },
        include: WITH_ACTIVITY,
      });
      if (replaced.length !== replaceIds.length) {
        throw new BadRequestException(
          'Some of this time has changed since it was opened. Open the day again',
        );
      }

      // Time waiting for approval, or approved, stays as it is.
      const held = await tx.timeSubmissionEntry.count({
        where: { logId: { in: replaceIds } },
      });
      if (held) {
        throw new BadRequestException(
          'Submitted time can’t be changed until it is approved or rejected',
        );
      }

      // Neither the day saved to nor one that entries are taken from may be locked.
      const date = toDbDate(dto.date);
      const locked = await tx.timeDayLock.count({
        where: {
          tenantId,
          employeeId,
          date: { in: [date, ...replaced.map((log) => log.date)] },
        },
      });
      if (locked) throw new BadRequestException('This day is locked');

      const others = await tx.timeLog.findMany({
        where: { tenantId, employeeId, date, id: { notIn: replaceIds } },
        select: { startMinute: true, endMinute: true },
      });
      if (rows.some((row) => others.some((other) => overlap(row, other)))) {
        throw new BadRequestException(
          'Some of this time is already logged on this date',
        );
      }

      const activityIds = await this.activitiesFor(
        tx,
        { tenantId, employeeId, userId: user.id },
        rows,
        replaced,
      );
      await tx.timeLog.deleteMany({
        where: {
          tenantId,
          employeeId,
          id: { in: replaceIds.filter((id) => !keptIds.includes(id)) },
        },
      });

      const saved: LogWithActivity[] = [];
      for (const [index, row] of rows.entries()) {
        const data = {
          programmeId: row.programmeId,
          activityId: activityIds[index],
          date,
          startMinute: row.startMinute,
          endMinute: row.endMinute,
        };
        saved.push(
          row.id
            ? await tx.timeLog.update({
                where: { id: row.id },
                data,
                include: WITH_ACTIVITY,
              })
            : await tx.timeLog.create({
                data: { ...data, tenantId, employeeId },
                include: WITH_ACTIVITY,
              }),
        );
      }
      return saved.map(serialize);
    }, SAVE_TRANSACTION);
  }

  /**
   * The activity each row is logged against, adding any new to its programme. Time goes only to a
   * programme you manage or belong to, that isn't archived, on an activity that isn't completed. A
   * replaced entry may keep what it already had.
   */
  private async activitiesFor(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; employeeId: string; userId: string },
    rows: TimeEntryDto[],
    replaced: LogWithActivity[],
  ) {
    const { tenantId, employeeId, userId } = actor;
    const programmes = await tx.timeProgramme.findMany({
      where: { tenantId, id: { in: rows.map((r) => r.programmeId) } },
      include: { members: { where: { employeeId, isMember: true } } },
    });

    const ids: string[] = [];
    for (const row of rows) {
      const programme = programmes.find((p) => p.id === row.programmeId);
      if (!programme)
        throw new BadRequestException('Choose an existing project');
      const hadProgramme = replaced.some((r) => r.programmeId === programme.id);
      const belongs =
        programme.managerId === employeeId || programme.members.length > 0;
      if (!hadProgramme && (programme.isArchived || !belongs)) {
        throw new BadRequestException(
          'One of these projects is archived, or you are no longer on it',
        );
      }

      const nameKey = activityNameKey(row.activity);
      const activity = await tx.timeProgrammeActivity.upsert({
        where: {
          programmeId_nameKey: { programmeId: programme.id, nameKey },
        },
        create: {
          tenantId,
          programmeId: programme.id,
          name: row.activity,
          nameKey,
          createdByUserId: userId,
        },
        update: {},
      });
      const keepsIts = replaced.some(
        (r) => r.id === row.id && r.activityId === activity.id,
      );
      if (activity.completedAt && !keepsIts) {
        throw new BadRequestException(
          `“${activity.name}” is completed. Reopen it to log time against it`,
        );
      }
      ids.push(activity.id);
    }
    return ids;
  }
}
