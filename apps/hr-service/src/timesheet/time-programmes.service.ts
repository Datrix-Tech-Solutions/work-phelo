import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { Prisma } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { HR_PERMISSION_DENY_MESSAGE } from '../auth/access-scope';
import { timeAccess } from './time-access';
import {
  AddTimeActivitiesDto,
  CreateTimeProgrammeDto,
  TimeClientRefDto,
  UpdateTimeProgrammeDto,
} from './dto/time-programme.dto';

const WITH_TEAM = {
  members: { orderBy: { createdAt: 'asc' } },
  activities: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.TimeProgrammeInclude;

type ProgrammeWithTeam = Prisma.TimeProgrammeGetPayload<{
  include: typeof WITH_TEAM;
}>;

/** One spelling of an activity's name for comparing. */
export const activityNameKey = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Each name once, whatever its case, keeping the first spelling. */
function uniqueActivities(names: string[]) {
  const unique = new Map<string, string>();
  for (const name of names.map((n) => n.trim()).filter(Boolean)) {
    const key = activityNameKey(name);
    if (!unique.has(key)) unique.set(key, name);
  }
  return [...unique].map(([nameKey, name]) => ({ nameKey, name }));
}

const toDate = (day: string | null | undefined) =>
  day === undefined ? undefined : day ? new Date(`${day}T00:00:00.000Z`) : null;
const toDay = (date: Date | null) =>
  date ? date.toISOString().slice(0, 10) : null;

/**
 * Time Sheet's programmes. Everyone sees the ones they manage or are a member of; permissions open up
 * the rest. A programme's manager sees its money and adds its activities without any permission.
 */
@Injectable()
export class TimeProgrammesService {
  constructor(private readonly prisma: PrismaService) {}

  private assert(condition: unknown): asserts condition {
    if (!condition) throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
  }

  private async actorEmployeeId(tenantId: string, user: RequestUser) {
    const employee = await this.prisma.employee.findFirst({
      where: { tenantId, userId: user.id },
      select: { id: true },
    });
    return employee?.id ?? null;
  }

  private accessTo(
    programme: ProgrammeWithTeam,
    user: RequestUser,
    actorId: string | null,
  ) {
    const manages = !!actorId && programme.managerId === actorId;
    const isMember =
      !!actorId &&
      programme.members.some((m) => m.isMember && m.employeeId === actorId);
    const edit = timeAccess.editProgrammes(user);
    return {
      see: manages || isMember || timeAccess.seeAllProgrammes(user),
      edit,
      finances: manages || timeAccess.seeFinances(user),
      // Members add activities as they log time against the programme.
      addActivities: edit || manages || isMember,
    };
  }

  /** Money is left out for those who may not see it. */
  private serialize(
    programme: ProgrammeWithTeam,
    user: RequestUser,
    actorId: string | null,
  ) {
    const { see: _see, ...access } = this.accessTo(programme, user, actorId);
    const money = (value: Prisma.Decimal | null) =>
      access.finances && value !== null ? Number(value) : null;
    return {
      id: programme.id,
      name: programme.name,
      sourceProjectId: programme.sourceProjectId,
      client: programme.clientId
        ? {
            id: programme.clientId,
            name: programme.clientName ?? 'Unnamed client',
            source: programme.clientSource ?? 'MARKETING',
          }
        : null,
      managerId: programme.managerId,
      memberIds: programme.members
        .filter((m) => m.isMember)
        .map((m) => m.employeeId),
      startDate: toDay(programme.startDate),
      endDate: toDay(programme.endDate),
      budget: money(programme.budget),
      estimatedHours: Number(programme.estimatedHours),
      memberRates: access.finances
        ? Object.fromEntries(
            programme.members
              .filter((m) => m.hourlyRate !== null)
              .map((m) => [m.employeeId, Number(m.hourlyRate)]),
          )
        : {},
      billing: {
        method: programme.billingMethod,
        fixedFee: money(programme.fixedFee),
      },
      tracking: programme.trackingMethod
        ? {
            method: programme.trackingMethod,
            hours: Number(programme.trackingHours ?? 0),
            cost: money(programme.trackingCost) ?? 0,
            alertPercent: programme.alertPercent,
          }
        : null,
      activities: programme.activities.map((a) => ({
        id: a.id,
        name: a.name,
        completedAt: a.completedAt?.toISOString() ?? null,
      })),
      isArchived: programme.isArchived,
      access,
    };
  }

  /** The programme, if the person may see it; otherwise it is not there as far as they know. */
  private async findVisible(tenantId: string, user: RequestUser, id: string) {
    const [programme, actorId] = await Promise.all([
      this.prisma.timeProgramme.findFirst({
        where: { id, tenantId },
        include: WITH_TEAM,
      }),
      this.actorEmployeeId(tenantId, user),
    ]);
    if (!programme) throw new NotFoundException('Programme not found');
    const access = this.accessTo(programme, user, actorId);
    if (!access.see) throw new NotFoundException('Programme not found');
    return { programme, actorId, access };
  }

  private async reload(tenantId: string, user: RequestUser, id: string) {
    const { programme, actorId } = await this.findVisible(tenantId, user, id);
    return this.serialize(programme, user, actorId);
  }

  private async assertEmployees(tenantId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const found = await this.prisma.employee.count({
      where: { tenantId, id: { in: unique } },
    });
    if (found !== unique.length) {
      throw new BadRequestException('Choose existing employees');
    }
  }

  /** A project client is checked against the company's own list and named from it. */
  private async clientColumns(
    tenantId: string,
    client: TimeClientRefDto | null | undefined,
  ) {
    if (client === undefined) return {};
    if (client === null) {
      return { clientId: null, clientName: null, clientSource: null };
    }
    if (client.source === 'MARKETING') {
      return {
        clientId: client.id,
        clientName: client.name,
        clientSource: client.source,
      };
    }
    const saved = await this.prisma.projectClient.findFirst({
      where: { id: client.id, tenantId },
      select: { id: true, name: true },
    });
    if (!saved) throw new BadRequestException('Choose an existing client');
    return {
      clientId: saved.id,
      clientName: saved.name,
      clientSource: client.source,
    };
  }

  private assertDates(start: Date | null, end: Date | null) {
    if (start && end && end < start) {
      throw new BadRequestException('The end date is before the start date');
    }
  }

  private setupColumns(dto: CreateTimeProgrammeDto | UpdateTimeProgrammeDto) {
    return {
      ...(dto.billing
        ? {
            billingMethod: dto.billing.method,
            fixedFee: dto.billing.fixedFee ?? null,
          }
        : {}),
      ...(dto.tracking
        ? {
            trackingMethod: dto.tracking.method,
            trackingHours: dto.tracking.hours,
            trackingCost: dto.tracking.cost,
            alertPercent: dto.tracking.alertPercent,
          }
        : {}),
    };
  }

  async findAll(tenantId: string, user: RequestUser) {
    const actorId = await this.actorEmployeeId(tenantId, user);
    const everything = timeAccess.seeAllProgrammes(user);
    if (!everything && !actorId) return [];
    const programmes = await this.prisma.timeProgramme.findMany({
      where: {
        tenantId,
        ...(everything || !actorId
          ? {}
          : {
              OR: [
                { managerId: actorId },
                { members: { some: { employeeId: actorId, isMember: true } } },
              ],
            }),
      },
      include: WITH_TEAM,
      orderBy: { createdAt: 'asc' },
    });
    return programmes.map((p) => this.serialize(p, user, actorId));
  }

  async create(
    tenantId: string,
    user: RequestUser,
    dto: CreateTimeProgrammeDto,
  ) {
    this.assert(timeAccess.createProgrammes(user));
    const actorId = await this.actorEmployeeId(tenantId, user);
    const managerId = dto.managerId || null;
    const memberIds = [...new Set(dto.memberIds ?? [])];
    const team = new Set([...memberIds, ...(managerId ? [managerId] : [])]);
    const rates = new Map(
      (dto.memberRates ?? [])
        .filter((r) => r.rate > 0 && team.has(r.employeeId))
        .map((r) => [r.employeeId, r.rate]),
    );

    // Setting money needs the right to see it, unless it is the creator's own programme.
    const setsMoney =
      !!dto.budget ||
      !!dto.billing?.fixedFee ||
      !!dto.tracking?.cost ||
      rates.size > 0;
    const ownProgramme = !!actorId && managerId === actorId;
    this.assert(!setsMoney || ownProgramme || timeAccess.seeFinances(user));

    await this.assertEmployees(tenantId, [...team]);
    const startDate = toDate(dto.startDate) ?? null;
    const endDate = toDate(dto.endDate) ?? null;
    this.assertDates(startDate, endDate);
    const client = await this.clientColumns(tenantId, dto.client);

    const created = await this.prisma.timeProgramme.create({
      data: {
        tenantId,
        name: dto.name,
        sourceProjectId: dto.sourceProjectId || null,
        ...client,
        managerId,
        startDate,
        endDate,
        budget: dto.budget ?? 0,
        estimatedHours: dto.estimatedHours ?? 0,
        ...this.setupColumns(dto),
        createdByUserId: user.id,
        members: {
          create: [...team]
            // A manager who isn't a member only needs a row to hold a rate.
            .filter((id) => memberIds.includes(id) || rates.has(id))
            .map((employeeId) => ({
              tenantId,
              employeeId,
              isMember: memberIds.includes(employeeId),
              hourlyRate: rates.get(employeeId) ?? null,
            })),
        },
        activities: {
          create: uniqueActivities(dto.activities ?? []).map((activity) => ({
            tenantId,
            ...activity,
            createdByUserId: user.id,
          })),
        },
      },
      include: WITH_TEAM,
    });
    return this.serialize(created, user, actorId);
  }

  async update(
    tenantId: string,
    user: RequestUser,
    id: string,
    dto: UpdateTimeProgrammeDto,
  ) {
    const { programme, access } = await this.findVisible(tenantId, user, id);
    this.assert(access.edit);
    const setsMoney =
      dto.budget !== undefined || !!dto.billing || !!dto.tracking;
    this.assert(!setsMoney || access.finances);

    const managerId =
      dto.managerId === undefined ? programme.managerId : dto.managerId || null;
    const memberIds = [
      ...new Set(
        dto.memberIds ??
          programme.members.filter((m) => m.isMember).map((m) => m.employeeId),
      ),
    ];
    const teamChanges =
      dto.managerId !== undefined || dto.memberIds !== undefined;
    // Those already on the team stay valid; only newcomers are checked.
    const known = new Set([
      programme.managerId,
      ...programme.members.map((m) => m.employeeId),
    ]);
    await this.assertEmployees(
      tenantId,
      [...memberIds, ...(managerId ? [managerId] : [])].filter(
        (employeeId) => !known.has(employeeId),
      ),
    );
    const startDate = toDate(dto.startDate);
    const endDate = toDate(dto.endDate);
    this.assertDates(
      startDate === undefined ? programme.startDate : startDate,
      endDate === undefined ? programme.endDate : endDate,
    );
    const client = await this.clientColumns(tenantId, dto.client);

    await this.prisma.$transaction(async (tx) => {
      await tx.timeProgramme.update({
        where: { id },
        data: {
          name: dto.name,
          ...client,
          managerId: dto.managerId === undefined ? undefined : managerId,
          startDate,
          endDate,
          budget: dto.budget,
          estimatedHours: dto.estimatedHours,
          ...this.setupColumns(dto),
          isArchived: dto.isArchived,
        },
      });
      if (!teamChanges) return;

      // Leaving the team drops the person's rate; a manager keeps theirs without being a member.
      await tx.timeProgrammeMember.deleteMany({
        where: {
          programmeId: id,
          employeeId: {
            notIn: [...memberIds, ...(managerId ? [managerId] : [])],
          },
        },
      });
      if (managerId && !memberIds.includes(managerId)) {
        await tx.timeProgrammeMember.updateMany({
          where: { programmeId: id, employeeId: managerId },
          data: { isMember: false },
        });
      }
      for (const employeeId of memberIds) {
        await tx.timeProgrammeMember.upsert({
          where: { programmeId_employeeId: { programmeId: id, employeeId } },
          create: { tenantId, programmeId: id, employeeId },
          update: { isMember: true },
        });
      }
    });
    return this.reload(tenantId, user, id);
  }

  async setMemberRate(
    tenantId: string,
    user: RequestUser,
    id: string,
    employeeId: string,
    rate: number,
  ) {
    const { programme, access } = await this.findVisible(tenantId, user, id);
    this.assert(access.edit && access.finances);
    const row = programme.members.find((m) => m.employeeId === employeeId);
    const isMember = !!row?.isMember;
    if (!isMember && programme.managerId !== employeeId) {
      throw new BadRequestException('That person is not on this programme');
    }

    const where = { programmeId_employeeId: { programmeId: id, employeeId } };
    if (rate > 0) {
      await this.prisma.timeProgrammeMember.upsert({
        where,
        create: {
          tenantId,
          programmeId: id,
          employeeId,
          isMember,
          hourlyRate: rate,
        },
        update: { hourlyRate: rate },
      });
    } else if (isMember) {
      await this.prisma.timeProgrammeMember.update({
        where,
        data: { hourlyRate: null },
      });
    } else if (row) {
      await this.prisma.timeProgrammeMember.delete({ where });
    }
    return this.reload(tenantId, user, id);
  }

  /** Names already on the programme are left as they are. */
  async addActivities(
    tenantId: string,
    user: RequestUser,
    id: string,
    dto: AddTimeActivitiesDto,
  ) {
    const { access } = await this.findVisible(tenantId, user, id);
    this.assert(access.addActivities);
    await this.prisma.timeProgrammeActivity.createMany({
      data: uniqueActivities(dto.names).map((activity) => ({
        tenantId,
        programmeId: id,
        ...activity,
        createdByUserId: user.id,
      })),
      skipDuplicates: true,
    });
    return this.reload(tenantId, user, id);
  }

  async setActivityCompleted(
    tenantId: string,
    user: RequestUser,
    id: string,
    activityId: string,
    completed: boolean,
  ) {
    const { programme, access } = await this.findVisible(tenantId, user, id);
    this.assert(access.edit);
    const activity = programme.activities.find((a) => a.id === activityId);
    if (!activity) throw new NotFoundException('Activity not found');
    await this.prisma.timeProgrammeActivity.update({
      where: { id: activityId },
      data: {
        completedAt: completed ? (activity.completedAt ?? new Date()) : null,
      },
    });
    return this.reload(tenantId, user, id);
  }

  async removeActivity(
    tenantId: string,
    user: RequestUser,
    id: string,
    activityId: string,
  ) {
    const { programme, access } = await this.findVisible(tenantId, user, id);
    this.assert(access.edit);
    if (!programme.activities.some((a) => a.id === activityId)) {
      throw new NotFoundException('Activity not found');
    }
    const logged = await this.prisma.timeLog.count({
      where: { tenantId, activityId },
    });
    if (logged) {
      throw new BadRequestException(
        'An activity with time logged against it can’t be deleted',
      );
    }
    await this.prisma.timeProgrammeActivity.delete({
      where: { id: activityId },
    });
    return this.reload(tenantId, user, id);
  }
}
