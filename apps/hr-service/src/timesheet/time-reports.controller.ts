import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { RequestUser } from '@work-phelo/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { FeatureGuard } from '../auth/guards/feature.guard';
import { RequireFeature } from '../auth/decorators/feature.decorator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { PermissionExempt } from '../auth/decorators/permissions.decorator';
import { TimeReportsService } from './time-reports.service';
import { TimeReportQueryDto } from './dto/time-approval.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet reports')
@Controller('timesheet/reports')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeReportsController {
  constructor(private readonly reports: TimeReportsService) {}

  @PermissionExempt(
    'service-policy',
    'TimeReportsController.byUser delegates caller and tenant scope to its existing policy checks.',
  )
  @Get('by-user')
  @ApiOperation({ summary: 'Approved hours of each person, by project' })
  byUser(@Query() query: TimeReportQueryDto, @Req() req: Req_) {
    return this.reports.byUser(req.user.tenantId, req.user, query);
  }

  @PermissionExempt(
    'service-policy',
    'TimeReportsController.byProject delegates caller and tenant scope to its existing policy checks.',
  )
  @Get('by-project')
  @ApiOperation({ summary: 'Approved hours and cost of each project' })
  byProject(@Query() query: TimeReportQueryDto, @Req() req: Req_) {
    return this.reports.byProject(req.user.tenantId, req.user, query);
  }
}
