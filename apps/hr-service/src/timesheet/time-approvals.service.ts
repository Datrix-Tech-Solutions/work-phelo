import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import {
  Prisma,
  TimeApprovalFrequency,
  TimeSubmissionStatus,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { HR_PERMISSION_DENY_MESSAGE } from '../auth/access-scope';
import { timeAccess } from './time-access';
import {
  ListApprovalsQueryDto,
  SetApprovalFrequencyDto,
  SubmitTimeDto,
} from './dto/time-approval.dto';
import {
  holdPeoplesTime,
  submissionPeriod,
  toDayKey,
  toDbDate,
} from './time-days';

const WITH_PERSON = {
  employee: { select: { firstName: true, lastName: true } },
} satisfies Prisma.TimeSubmissionInclude;

type Submission = Prisma.TimeSubmissionGetPayload<{
  include: typeof WITH_PERSON;
}>;

const serialize = (s: Submission) => ({
  id: s.id,
  employeeId: s.employeeId,
  name: `${s.employee.firstName} ${s.employee.lastName}`.trim(),
  frequency: s.frequency,
  from: toDayKey(s.periodFrom),
  to: toDayKey(s.periodTo),
  minutes: s.minutes,
  submittedAt: s.submittedAt.toISOString(),
  status: s.status,
  decidedAt: s.decidedAt?.toISOString() ?? null,
  reason: s.decisionReason,
});

/** The most a single request may reach over, so one can't ask for years of time at once. */
const MAX_SUBMIT_DAYS = 400;
/** The most submissions listed at once. */
const LIST_LIMIT = 500;
const DAY_MS = 86_400_000;

/**
 * Time sent for approval. People submit their own, in the periods the company chose; those with the
 * permission approve or reject it. Time in a pending or approved submission can't be changed, and
 * rejecting one gives its time back.
 */
@Injectable()
export class TimeApprovalsService {
  constructor(private readonly prisma: PrismaService) {}

  private async actorEmployeeId(tenantId: string, user: RequestUser) {
    const employee = await this.prisma.employee.findFirst({
      where: { tenantId, userId: user.id },
      select: { id: true },
    });
    return employee?.id ?? null;
  }

  /** How often time is submitted. Everyone needs it, to know what they will be submitting. */
  async settings(tenantId: string) {
    const row = await this.prisma.timeApprovalSetting.findUnique({
      where: { tenantId },
    });
    return { frequency: row?.frequency ?? TimeApprovalFrequency.WEEKLY };
  }

  async setFrequency(
    tenantId: string,
    user: RequestUser,
    dto: SetApprovalFrequencyDto,
  ) {
    if (!timeAccess.decideApprovals(user)) {
      throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
    }
    const row = await this.prisma.timeApprovalSetting.upsert({
      where: { tenantId },
      create: { tenantId, frequency: dto.frequency, updatedByUserId: user.id },
      update: { frequency: dto.frequency, updatedByUserId: user.id },
    });
    return { frequency: row.frequency };
  }

  /** Your own submissions, or with the permission everyone's. */
  async findAll(
    tenantId: string,
    user: RequestUser,
    query: ListApprovalsQueryDto = {},
  ) {
    const everyone = timeAccess.seeAllApprovals(user) && !query.mine;
    const actorId = everyone
      ? null
      : await this.actorEmployeeId(tenantId, user);
    if (!everyone && !actorId) return [];

    const submissions = await this.prisma.timeSubmission.findMany({
      where: {
        tenantId,
        ...(actorId ? { employeeId: actorId } : {}),
        ...(query.status === 'pending'
          ? { status: TimeSubmissionStatus.PENDING }
          : query.status === 'history'
            ? {
                status: {
                  in: [
                    TimeSubmissionStatus.APPROVED,
                    TimeSubmissionStatus.REJECTED,
                  ],
                },
              }
            : {}),
      },
      include: WITH_PERSON,
      orderBy: { submittedAt: 'desc' },
      take: LIST_LIMIT,
    });
    return submissions.map(serialize);
  }

  /**
   * Submits the caller's own time that isn't submitted yet, one submission for each period it falls in.
   * Whole periods are submitted, so the dates asked for may be reached past at either end.
   */
  async submit(tenantId: string, user: RequestUser, dto: SubmitTimeDto) {
    const employeeId = await this.actorEmployeeId(tenantId, user);
    if (!employeeId) {
      throw new ForbiddenException(
        'Your account isn’t linked to an employee record, so time can’t be submitted',
      );
    }
    const days =
      (toDbDate(dto.to).getTime() - toDbDate(dto.from).getTime()) / DAY_MS;
    if (days < 0) throw new BadRequestException('to must not be before from');
    if (days > MAX_SUBMIT_DAYS) {
      throw new BadRequestException('Submit a shorter stretch of time');
    }

    const { frequency } = await this.settings(tenantId);
    const range = {
      from: submissionPeriod(frequency, dto.from).from,
      to: submissionPeriod(frequency, dto.to).to,
    };

    return this.prisma.$transaction(async (tx) => {
      // Nobody changes this time between choosing it and holding it.
      await holdPeoplesTime(tx, tenantId, [employeeId]);
      const logs = await tx.timeLog.findMany({
        where: {
          tenantId,
          employeeId,
          date: { gte: toDbDate(range.from), lte: toDbDate(range.to) },
          submission: null,
        },
        select: { id: true, date: true, startMinute: true, endMinute: true },
      });

      const periods = new Map<string, typeof logs>();
      for (const log of logs) {
        const { from } = submissionPeriod(frequency, toDayKey(log.date));
        periods.set(from, [...(periods.get(from) ?? []), log]);
      }
      if (periods.size === 0) {
        throw new BadRequestException('There is no time left to submit here');
      }

      const created: Submission[] = [];
      for (const [from, own] of [...periods.entries()].sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        created.push(
          await tx.timeSubmission.create({
            data: {
              tenantId,
              employeeId,
              frequency,
              periodFrom: toDbDate(from),
              periodTo: toDbDate(submissionPeriod(frequency, from).to),
              minutes: own.reduce(
                (sum, log) => sum + log.endMinute - log.startMinute,
                0,
              ),
              submittedByUserId: user.id,
              entries: { create: own.map((log) => ({ logId: log.id })) },
            },
            include: WITH_PERSON,
          }),
        );
      }
      return created.map(serialize);
    });
  }

  /** Approving keeps the time held; rejecting gives it back. Only a pending one can be decided. */
  async decide(
    tenantId: string,
    user: RequestUser,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string,
  ) {
    if (!timeAccess.decideApprovals(user)) {
      throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
    }
    const why = reason?.trim();
    if (decision === TimeSubmissionStatus.REJECTED && !why) {
      throw new BadRequestException('Say why the time is being rejected');
    }
    return this.prisma.$transaction(async (tx) => {
      const decided = await tx.timeSubmission.updateMany({
        where: { id, tenantId, status: TimeSubmissionStatus.PENDING },
        data: {
          status: decision,
          decidedByUserId: user.id,
          decidedAt: new Date(),
          decisionReason:
            decision === TimeSubmissionStatus.REJECTED ? why : null,
        },
      });
      if (decided.count === 0) {
        const exists = await tx.timeSubmission.count({
          where: { id, tenantId },
        });
        if (!exists) throw new NotFoundException('Submission not found');
        throw new ConflictException('This has already been decided');
      }
      if (decision === TimeSubmissionStatus.REJECTED) {
        await tx.timeSubmissionEntry.deleteMany({
          where: { submissionId: id },
        });
      }
      const submission = await tx.timeSubmission.findUniqueOrThrow({
        where: { id },
        include: WITH_PERSON,
      });
      return serialize(submission);
    });
  }
}
