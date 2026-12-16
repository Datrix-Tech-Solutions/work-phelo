import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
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
import { TimeLocksService } from './time-locks.service';
import { SetTimeLocksDto } from './dto/time-entry.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet locks')
@Controller('timesheet/locks')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeLocksController {
  constructor(private readonly locks: TimeLocksService) {}

  @PermissionExempt(
    'service-policy',
    'TimeLocksController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List the locked days of each employee' })
  findAll(@Req() req: Req_) {
    return this.locks.findAll(req.user.tenantId, req.user);
  }

  @PermissionExempt(
    'service-policy',
    'TimeLocksController.set delegates caller and tenant scope to its existing policy checks.',
  )
  @Put()
  @ApiOperation({ summary: 'Lock or unlock days of employees’ time' })
  set(@Body() dto: SetTimeLocksDto, @Req() req: Req_) {
    return this.locks.set(req.user.tenantId, req.user, dto);
  }
}
