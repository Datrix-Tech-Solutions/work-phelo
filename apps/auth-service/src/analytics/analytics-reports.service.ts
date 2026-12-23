import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import {
  ReportBlock,
  ReportLevelFilterDto,
  ReportPeriodDto,
} from '@work-phelo/report-engine';
import { Prisma } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  SaveAnalyticsReportDto,
  UpdateAnalyticsReportDto,
} from './dto/save-analytics-report.dto';

/** What is stored in `AnalyticsReport.definition` (schemaVersion 1). */
interface ReportDefinition {
  period: ReportPeriodDto | null;
  /** Filters for the whole report. Absent in reports saved before they existed. */
  filters?: ReportLevelFilterDto[];
  blocks: ReportBlock[];
}

const SUMMARY = {
  id: true,
  name: true,
  description: true,
  type: true,
  visibility: true,
  createdBy: true,
  createdByName: true,
  createdAt: true,
  updatedAt: true,
} as const;

const DEFINITION_VERSION = 1;

/**
 * Saved Analytics reports. They belong to the platform, not to any module: a report holds the
 * recipe for each table or chart, and the service that owns each dataset checks, and runs it,
 * every time the report is opened. Nothing here reads, or keeps, business data.
 */
@Injectable()
export class AnalyticsReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Reports the person may see: everyone's shared ones, and their own private ones. Nobody else's. */
  private visibleTo(user: RequestUser) {
    return {
      tenantId: user.tenantId,
      OR: [{ visibility: 'EVERYONE' }, { createdBy: user.id }],
    };
  }

  list(user: RequestUser) {
    return this.prisma.analyticsReport.findMany({
      where: this.visibleTo(user),
      select: SUMMARY,
      orderBy: { updatedAt: 'desc' },
    });
  }

  /** A private report that isn't theirs is "not found", admins included. */
  async get(user: RequestUser, id: string) {
    const report = await this.prisma.analyticsReport.findFirst({
      where: { id, ...this.visibleTo(user) },
    });
    if (!report) throw new NotFoundException('Report not found');
    return report;
  }

  async create(user: RequestUser, dto: SaveAnalyticsReportDto) {
    this.assertShape(dto.type, dto.blocks);
    await this.assertNameFree(user.tenantId, dto.name);

    try {
      return await this.prisma.analyticsReport.create({
        data: {
          tenantId: user.tenantId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          type: dto.type,
          schemaVersion: DEFINITION_VERSION,
          visibility: dto.visibility ?? 'PRIVATE',
          definition: this.toDefinition(dto.period, dto.blocks, dto.filters),
          createdBy: user.id,
          createdByName: user.firstName || user.email,
        },
      });
    } catch (error) {
      throw this.nameClash(error);
    }
  }

  async update(user: RequestUser, id: string, dto: UpdateAnalyticsReportDto) {
    const existing = await this.get(user, id);
    this.assertCanChange(user, existing.createdBy);
    // Who can see a report is the author's call alone, whatever an admin may otherwise change.
    if (
      dto.visibility !== undefined &&
      dto.visibility !== existing.visibility &&
      user.id !== existing.createdBy
    ) {
      throw new ForbiddenException(
        'Only the person who saved this report can change who sees it.',
      );
    }

    const current = existing.definition as unknown as ReportDefinition;
    const type = dto.type ?? (existing.type as SaveAnalyticsReportDto['type']);
    const blocks: ReportBlock[] =
      (dto.blocks as ReportBlock[] | undefined) ?? current.blocks;
    const period = dto.period !== undefined ? dto.period : current.period;
    // Left as saved unless the change says otherwise; an empty list clears them.
    const filters = dto.filters !== undefined ? dto.filters : current.filters;

    // Checked as a whole: changing the type alone would leave blocks that don't fit it.
    this.assertShape(type, blocks);
    if (dto.name && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      await this.assertNameFree(user.tenantId, dto.name, id);
    }

    try {
      return await this.prisma.analyticsReport.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description.trim() || null }
            : {}),
          type,
          schemaVersion: DEFINITION_VERSION,
          ...(dto.visibility ? { visibility: dto.visibility } : {}),
          definition: this.toDefinition(period ?? undefined, blocks, filters),
        },
      });
    } catch (error) {
      throw this.nameClash(error);
    }
  }

  async remove(user: RequestUser, id: string) {
    const existing = await this.get(user, id);
    this.assertCanChange(user, existing.createdBy);
    await this.prisma.analyticsReport.delete({ where: { id } });
    return { message: 'Report deleted' };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Anyone with access may open a saved report; only its author (or an admin) may change it. */
  private assertCanChange(user: RequestUser, createdBy: string) {
    if (
      user.role === 'TENANT_ADMIN' ||
      user.role === 'SUPER_ADMIN' ||
      user.id === createdBy
    ) {
      return;
    }
    throw new ForbiddenException(
      'Only the person who saved this report can change it.',
    );
  }

  /**
   * Only the shape is checked here. Which datasets and fields exist, and which of them the
   * person may use, belongs to the module that runs them, and is checked each time they run.
   */
  private assertShape(type: string, blocks: ReportBlock[]) {
    if (type === 'TABLE' && blocks.length !== 1) {
      throw new BadRequestException('A table report has exactly one table.');
    }
  }

  private toDefinition(
    period: ReportPeriodDto | undefined,
    blocks: ReportBlock[] | SaveAnalyticsReportDto['blocks'],
    filters?: ReportLevelFilterDto[],
  ) {
    const definition: ReportDefinition = {
      period: period ?? null,
      ...(filters?.length ? { filters } : {}),
      blocks: blocks as ReportBlock[],
    };
    return definition as unknown as Prisma.InputJsonValue;
  }

  private async assertNameFree(tenantId: string, name: string, ownId?: string) {
    const clash = await this.prisma.analyticsReport.findFirst({
      where: {
        tenantId,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(ownId ? { id: { not: ownId } } : {}),
      },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException('Another report already has that name.');
    }
  }

  /** Two requests racing past the check still hit the database's own unique name rule. */
  private nameClash(error: unknown): unknown {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException('Another report already has that name.');
    }
    return error;
  }
}
