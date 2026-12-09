import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { MarketingFleetServiceKind } from '../../prisma/generated/client';
import { callHr } from '../hr/call-hr';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateFleetServiceRecordDto,
  QueryFleetServiceRecordsDto,
} from './dto/fleet-service-record.dto';
import { maintenanceSchedule, serviceTotals } from './fleet-service-records';
import { HrFleetClient } from './hr-fleet.client';

const FUTURE_DATE_MESSAGE = 'The service date cannot be in the future';

type RecordRow = {
  id: string;
  kind: MarketingFleetServiceKind;
  serviceDate: Date;
  cost: { toString(): string };
  description: string | null;
  vendor: string | null;
  odometer: number | null;
  createdAt: Date;
};

const toDto = (row: RecordRow) => ({
  id: row.id,
  kind: row.kind,
  serviceDate: row.serviceDate.toISOString().slice(0, 10),
  cost: Number(row.cost.toString()),
  description: row.description,
  vendor: row.vendor,
  odometer: row.odometer,
  createdAt: row.createdAt,
});

/**
 * The maintenance and repair history of a vehicle. Every query is scoped by the tenant from the
 * verified session, and the vehicle is confirmed to exist in HR for that tenant first.
 * Recording work never changes the vehicle's status: moving it into maintenance stays a
 * separate, deliberate step.
 */
@Injectable()
export class FleetServiceRecordsService {
  private readonly logger = new Logger(FleetServiceRecordsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hr: HrFleetClient,
  ) {}

  async list(
    user: RequestUser,
    assetId: string,
    query: QueryFleetServiceRecordsDto = {},
  ) {
    await this.assertVehicle(user.tenantId, assetId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = {
      tenantId: user.tenantId,
      assetId,
      ...(query.kind ? { kind: query.kind } : {}),
    };

    const [rows, total, summary] = await Promise.all([
      this.prisma.marketingFleetServiceRecord.findMany({
        where,
        orderBy: [{ serviceDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.marketingFleetServiceRecord.count({ where }),
      this.summary(user.tenantId, assetId),
    ]);

    return {
      data: rows.map(toDto),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary,
    };
  }

  async create(
    user: RequestUser,
    assetId: string,
    dto: CreateFleetServiceRecordDto,
  ) {
    await this.assertVehicle(user.tenantId, assetId);
    const serviceDate = new Date(`${dto.serviceDate}T00:00:00.000Z`);
    if (dto.serviceDate > new Date().toISOString().slice(0, 10)) {
      throw new BadRequestException(FUTURE_DATE_MESSAGE);
    }

    const record = await this.prisma.marketingFleetServiceRecord.create({
      data: {
        tenantId: user.tenantId,
        assetId,
        kind: dto.kind,
        serviceDate,
        cost: dto.cost,
        description: dto.description,
        vendor: dto.vendor,
        odometer: dto.odometer,
        createdByUserId: user.id,
      },
    });
    return {
      record: toDto(record),
      summary: await this.summary(user.tenantId, assetId),
    };
  }

  async remove(user: RequestUser, assetId: string, recordId: string) {
    await this.assertVehicle(user.tenantId, assetId);
    const { count } = await this.prisma.marketingFleetServiceRecord.deleteMany({
      where: { id: recordId, tenantId: user.tenantId, assetId },
    });
    if (!count) throw new NotFoundException('Service record not found');
    return {
      success: true,
      summary: await this.summary(user.tenantId, assetId),
    };
  }

  /** Counts, costs and the next-service schedule for one vehicle. */
  private async summary(tenantId: string, assetId: string) {
    const [groups, lastMaintenance, details] = await Promise.all([
      this.prisma.marketingFleetServiceRecord.groupBy({
        by: ['kind'],
        where: { tenantId, assetId },
        _count: { _all: true },
        _sum: { cost: true },
      }),
      this.prisma.marketingFleetServiceRecord.aggregate({
        where: { tenantId, assetId, kind: 'MAINTENANCE' },
        _max: { serviceDate: true },
      }),
      this.prisma.marketingFleetVehicle.findUnique({
        where: { tenantId_assetId: { tenantId, assetId } },
        select: {
          maintenanceIntervalValue: true,
          maintenanceIntervalUnit: true,
        },
      }),
    ]);
    return {
      ...serviceTotals(
        groups.map((group) => ({
          kind: group.kind,
          count: group._count._all,
          cost: Number(group._sum.cost?.toString() ?? 0),
        })),
      ),
      schedule: maintenanceSchedule(
        details?.maintenanceIntervalValue,
        details?.maintenanceIntervalUnit,
        lastMaintenance._max.serviceDate,
      ),
    };
  }

  /** 404s (via HR) when the asset is not a vehicle of this tenant. */
  private assertVehicle(tenantId: string, assetId: string) {
    return callHr(
      this.logger,
      () => this.hr.getVehicle(tenantId, assetId),
      'Fleet vehicles are temporarily unavailable. Please try again.',
    );
  }
}
