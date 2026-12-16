import {
  Body,
  Controller,
  Get,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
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
import { TimeEntriesService } from './time-entries.service';
import {
  ListTimeEntriesQueryDto,
  SaveTimeEntriesDto,
} from './dto/time-entry.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet entries')
@Controller('timesheet/entries')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeEntriesController {
  constructor(private readonly entries: TimeEntriesService) {}

  @PermissionExempt(
    'service-policy',
    'TimeEntriesController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List the logged time visible to the current user' })
  findAll(@Query() query: ListTimeEntriesQueryDto, @Req() req: Req_) {
    return this.entries.findAll(req.user.tenantId, req.user, query);
  }

  @PermissionExempt(
    'service-policy',
    'TimeEntriesController.totals delegates caller and tenant scope to its existing policy checks.',
  )
  @Get('totals')
  @ApiOperation({
    summary: 'All visible time added up by programme, person and activity',
  })
  totals(@Req() req: Req_) {
    return this.entries.totals(req.user.tenantId, req.user);
  }

  @PermissionExempt(
    'service-policy',
    'TimeEntriesController.save delegates caller and tenant scope to its existing policy checks.',
  )
  @Put()
  @ApiOperation({
    summary: 'Save a day of your own time, adding to it or replacing entries',
  })
  save(@Body() dto: SaveTimeEntriesDto, @Req() req: Req_) {
    return this.entries.save(req.user.tenantId, req.user, dto);
  }
}
