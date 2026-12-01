import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { HR_PERMISSION_DENY_MESSAGE } from '../auth/access-scope';
import { timeAccess } from './time-access';
import { SetTimeLocksDto } from './dto/time-entry.dto';
import { holdPeoplesTime, toDayKey, toDbDate } from './time-days';

/** Days of a person's time that can't be changed. Locking one is nothing more than that. */
@Injectable()
export class TimeLocksService {
  constructor(private readonly prisma: PrismaService) {}

  /** The locked days of each employee the caller may see: their own, or with a permission all. */
  async findAll(tenantId: string, user: RequestUser) {
    const everything = timeAccess.seeAllTime(user) || timeAccess.lockTime(user);
    const actor = everything
      ? null
      : await this.prisma.employee.findFirst({
          where: { tenantId, userId: user.id },
          select: { id: true },
        });
    if (!everything && !actor) return {};
    const locks = await this.prisma.timeDayLock.findMany({
      where: { tenantId, ...(actor ? { employeeId: actor.id } : {}) },
      select: { employeeId: true, date: true },
    });
    const days: Record<string, string[]> = {};
    for (const lock of locks) {
      (days[lock.employeeId] ??= []).push(toDayKey(lock.date));
    }
    return days;
  }

  /** Locking a day already locked, or unlocking an open one, changes nothing. */
  async set(tenantId: string, user: RequestUser, dto: SetTimeLocksDto) {
    if (!timeAccess.lockTime(user)) {
      throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
    }
    const employeeIds = [...new Set(dto.employeeIds)];
    const found = await this.prisma.employee.count({
      where: { tenantId, id: { in: employeeIds } },
    });
    if (found !== employeeIds.length) {
      throw new BadRequestException('Choose existing employees');
    }
    const dates = [...new Set(dto.days)].map(toDbDate);

    await this.prisma.$transaction(async (tx) => {
      await holdPeoplesTime(tx, tenantId, employeeIds);
      if (!dto.locked) {
        await tx.timeDayLock.deleteMany({
          where: {
            tenantId,
            employeeId: { in: employeeIds },
            date: { in: dates },
          },
        });
        return;
      }
      await tx.timeDayLock.createMany({
        data: employeeIds.flatMap((employeeId) =>
          dates.map((date) => ({
            tenantId,
            employeeId,
            date,
            lockedByUserId: user.id,
          })),
        ),
        skipDuplicates: true,
      });
    });
  }
}
