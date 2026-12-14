import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { OwnLeaveBalance } from '@work-phelo/config';
import type { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { accruedDaysToDate, availableAccruedDays } from './leave-accrual';

type Actor = Pick<RequestUser, 'id' | 'tenantId'>;
const replayPrefix = 'claim-';
const maxAuditBytes = 1_048_576;
const readUnavailable = () =>
  new ServiceUnavailableException('Leave balance unavailable');

@Injectable()
export class OwnLeaveAssistanceService {
  constructor(private readonly prisma: PrismaService) {}

  async read(actor: Actor, nonce: string): Promise<OwnLeaveBalance> {
    const directory = process.env.OWN_LEAVE_PROTOTYPE_STATE_DIR;
    const annualType = process.env.OWN_LEAVE_PROTOTYPE_ANNUAL_TYPE_ID;
    const secret = process.env.JWT_SECRET;
    const uid = process.getuid?.();
    if (
      !directory ||
      !isAbsolute(directory) ||
      !secret ||
      uid === undefined ||
      !annualType ||
      !/^[a-f0-9-]{36}$/.test(annualType) ||
      actor.tenantId !== process.env.OWN_LEAVE_PROTOTYPE_TENANT_ID
    )
      throw readUnavailable();

    const reference = createHash('sha256').update(nonce).digest('hex');
    const principal = createHmac('sha256', secret)
      .update(JSON.stringify(['own-leave-audit', actor.tenantId, actor.id]))
      .digest('hex');
    try {
      const folder = await open(
        directory,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
      );
      try {
        const state = await folder.stat();
        if (
          !state.isDirectory() ||
          state.uid !== uid ||
          (state.mode & 0o777) !== 0o700
        )
          throw readUnavailable();
        const claim = await open(
          join(directory, replayPrefix + reference),
          constants.O_WRONLY |
            constants.O_CREAT |
            constants.O_EXCL |
            constants.O_NOFOLLOW,
          0o600,
        );
        try {
          await claim.sync();
          await folder.sync();
        } finally {
          await claim.close();
        }
        await this.audit(directory, uid, reference, principal, 'started');
        try {
          const result = await this.snapshot(actor, annualType, new Date());
          await this.audit(directory, uid, reference, principal, 'ready');
          return result;
        } catch {
          await this.audit(directory, uid, reference, principal, 'unavailable');
          throw readUnavailable();
        }
      } finally {
        await folder.close();
      }
    } catch {
      throw readUnavailable();
    }
  }

  private async audit(
    directory: string,
    uid: number,
    reference: string,
    principal: string,
    outcome: 'started' | 'ready' | 'unavailable',
  ) {
    const file = await open(
      join(directory, 'audit.jsonl'),
      constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_NOFOLLOW |
        constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.uid !== uid ||
        (stat.mode & 0o777) !== 0o600 ||
        stat.size >= maxAuditBytes
      )
        throw readUnavailable();
      await file.writeFile(
        JSON.stringify({
          reference,
          principal,
          outcome,
          at: new Date().toISOString(),
        }) + '\n',
      );
      await file.sync();
    } finally {
      await file.close();
    }
  }

  private async snapshot(
    actor: Actor,
    annualType: string,
    asOf: Date,
  ): Promise<OwnLeaveBalance> {
    const year = asOf.getUTCFullYear();
    const activeEmployee = {
      tenantId: actor.tenantId,
      userId: actor.id,
      employmentStatus: {
        in: ['ACTIVE', 'PROBATION'] as ('ACTIVE' | 'PROBATION')[],
      },
      offboardedAt: null,
    };
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const [state] = await tx.$queryRaw<
          { mode: string }[]
        >`SELECT current_setting('transaction_read_only') AS mode`;
        if (state?.mode !== 'on') throw readUnavailable();
        const employee = await tx.employee.findFirst({
          where: activeEmployee,
          select: {
            id: true,
            employmentType: true,
            gender: true,
            hireDate: true,
          },
        });
        if (!employee) throw readUnavailable();
        const rows = await tx.leaveBalance.findMany({
          where: {
            tenantId: actor.tenantId,
            employeeId: employee.id,
            employee: activeEmployee,
            leaveTypeId: annualType,
            year,
            leaveType: {
              tenantId: actor.tenantId,
              isActive: true,
              AND: [
                {
                  OR: [
                    { applicableTo: { isEmpty: true } },
                    { applicableTo: { has: employee.employmentType } },
                  ],
                },
                {
                  OR: [
                    { applicableGenders: { isEmpty: true } },
                    ...(employee.gender
                      ? [{ applicableGenders: { has: employee.gender } }]
                      : []),
                  ],
                },
              ],
            },
          },
          select: {
            totalDays: true,
            usedDays: true,
            pendingDays: true,
            remainingDays: true,
            leaveType: { select: { isAccrued: true } },
          },
          take: 2,
        });
        const [balance] = rows;
        if (
          rows.length !== 1 ||
          ![
            balance.totalDays,
            balance.usedDays,
            balance.pendingDays,
            balance.remainingDays,
          ].every((days) => Number.isSafeInteger(days) && days >= 0)
        )
          throw readUnavailable();
        let availableDays = balance.remainingDays;
        if (balance.leaveType.isAccrued) {
          const { hireDate } = employee;
          if (
            !hireDate ||
            !Number.isFinite(hireDate.getTime()) ||
            hireDate > asOf
          )
            throw readUnavailable();
          const accrued = accruedDaysToDate({
            daysAllowed: balance.totalDays,
            year,
            hireDate,
            today: asOf,
          });
          availableDays = Math.min(
            availableDays,
            availableAccruedDays(balance, accrued),
          );
        }
        return {
          status: 'available',
          year,
          availableDays,
          asOf: asOf.toISOString(),
        };
      },
      { isolationLevel: 'RepeatableRead', maxWait: 300, timeout: 1_200 },
    );
  }
}
