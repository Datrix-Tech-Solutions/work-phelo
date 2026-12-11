import { Injectable } from '@nestjs/common';
import {
  AGGREGATIONS,
  CHART_TYPES,
  GRANULARITIES,
  MAX_BLOCKS_PER_REPORT,
  MAX_CHART_MEASURES,
  REPORT_ROW_CAP,
  ReportBlock,
  ReportEmployeesDto,
  RunReportDto,
  describeCatalog,
  employeeDataset,
  listEmployees,
  parsePeriod,
  runBlock,
  validateBlock,
} from '@work-phelo/report-engine';
import { RequestUser } from '@work-phelo/types';
import { AssigneesService } from '../assignees/assignees.service';
import { PrismaService } from '../prisma/prisma.service';
import { ANALYTICS_DATASETS, AnalyticsSource } from './analytics.datasets';

/** Marketing's side of the Analytics page. Saved reports are kept by hr-service. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assignees: AssigneesService,
  ) {}

  getCatalog(user: RequestUser) {
    return {
      datasets: describeCatalog(ANALYTICS_DATASETS, this.canUse(user)),
      chartTypes: CHART_TYPES,
      aggregations: AGGREGATIONS,
      granularities: GRANULARITIES,
      maxChartMeasures: MAX_CHART_MEASURES,
      maxBlocksPerReport: MAX_BLOCKS_PER_REPORT,
      pivot: true,
    };
  }

  async run(user: RequestUser, dto: RunReportDto) {
    const block = dto.block as ReportBlock;
    const dataset = validateBlock(
      ANALYTICS_DATASETS,
      block,
      dto.type,
      this.canUse(user),
    );
    const rows = await dataset.load(
      this.source(user),
      user.tenantId,
      parsePeriod(dto.period),
    );
    return runBlock(dataset, rows, block, {
      page: dto.page,
      pageSize: dto.pageSize,
      truncated: rows.length >= REPORT_ROW_CAP,
    });
  }

  /** The reps who appear in a dataset for these dates. */
  async employees(user: RequestUser, dto: ReportEmployeesDto) {
    const dataset = employeeDataset(
      ANALYTICS_DATASETS,
      dto.dataset,
      this.canUse(user),
    );
    const rows = await dataset.load(
      this.source(user),
      user.tenantId,
      parsePeriod(dto.period),
    );
    return listEmployees(dataset, rows);
  }

  // No dataset or field is closed outright: what a person sees is narrowed row by row.
  private canUse(user: RequestUser) {
    return (rule: string) =>
      user.role === 'SUPER_ADMIN' ||
      user.role === 'TENANT_ADMIN' ||
      user.permissions.includes(rule);
  }

  private source(user: RequestUser): AnalyticsSource {
    return {
      prisma: this.prisma,
      user,
      namesFor: (tenantId, ids) => this.assignees.namesFor(tenantId, ids),
    };
  }
}
