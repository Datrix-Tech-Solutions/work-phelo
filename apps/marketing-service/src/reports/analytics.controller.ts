import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ReportEmployeesDto, RunReportDto } from '@work-phelo/report-engine';
import { RequestUser } from '@work-phelo/types';
import { Request } from 'express';
import { RequireFeature } from '../auth/decorators/feature.decorator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { FeatureGuard } from '../auth/guards/feature.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AnalyticsService } from './analytics.service';

type AuthedRequest = Request & { user: RequestUser };

/**
 * The one gate to Analytics, whatever module the data is from. Without it there is no access;
 * with it, the loaders still narrow what each person sees to what their own lists would show.
 */
export const ANALYTICS_ACCESS = 'hr.reports:VIEW';

@Controller('reports')
@ApiTags('Marketing - Analytics')
@ApiCookieAuth('access_token')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('marketing')
@RequireFeature('marketing', 'sales-crm')
@RequirePermissions(ANALYTICS_ACCESS)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('catalog')
  @ApiOperation({ summary: 'Marketing datasets the report builder can use' })
  getCatalog(@Req() request: AuthedRequest) {
    return this.analytics.getCatalog(request.user);
  }

  @Post('run')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run one table or chart block and return its data' })
  run(@Req() request: AuthedRequest, @Body() dto: RunReportDto) {
    return this.analytics.run(request.user, dto);
  }

  @Post('employees')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reps a dataset can be narrowed to' })
  employees(@Req() request: AuthedRequest, @Body() dto: ReportEmployeesDto) {
    return this.analytics.employees(request.user, dto);
  }
}
