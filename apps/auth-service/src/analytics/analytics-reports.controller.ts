import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Permission } from '@work-phelo/config';
import { RequestUser } from '@work-phelo/types';
import { Request } from 'express';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AnalyticsReportsService } from './analytics-reports.service';
import {
  SaveAnalyticsReportDto,
  UpdateAnalyticsReportDto,
} from './dto/save-analytics-report.dto';

type AuthenticatedRequest = Request & { user: RequestUser };

@ApiTags('Analytics reports')
@Controller('analytics/reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth('access-token')
@RequirePermissions(Permission.VIEW_HR_REPORTS)
export class AnalyticsReportsController {
  constructor(private readonly reports: AnalyticsReportsService) {}

  @Get()
  @ApiOperation({
    summary:
      'List saved reports: those shared with everyone, and the caller’s own private ones',
  })
  list(@Req() req: AuthenticatedRequest) {
    return this.reports.list(req.user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one saved report with its definition' })
  @ApiParam({ name: 'id', description: 'Saved report UUID' })
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.reports.get(req.user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Save a report' })
  @ApiResponse({ status: 201, description: 'Report saved' })
  @ApiResponse({ status: 409, description: 'Name already in use' })
  create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SaveAnalyticsReportDto,
  ) {
    return this.reports.create(req.user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a saved report (author or admin only)' })
  @ApiParam({ name: 'id', description: 'Saved report UUID' })
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAnalyticsReportDto,
  ) {
    return this.reports.update(req.user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a saved report (author or admin only)' })
  @ApiParam({ name: 'id', description: 'Saved report UUID' })
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.reports.remove(req.user, id);
  }
}
