import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
import { TimeProgrammesService } from './time-programmes.service';
import {
  AddTimeActivitiesDto,
  CreateTimeProgrammeDto,
  SetTimeMemberRateDto,
  UpdateTimeActivityDto,
  UpdateTimeProgrammeDto,
} from './dto/time-programme.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet programmes')
@Controller('timesheet/programmes')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeProgrammesController {
  constructor(private readonly programmes: TimeProgrammesService) {}

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List the programmes visible to the current user' })
  findAll(@Req() req: Req_) {
    return this.programmes.findAll(req.user.tenantId, req.user);
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.create delegates caller and tenant scope to its existing policy checks.',
  )
  @Post()
  @ApiOperation({ summary: 'Add a programme' })
  create(@Body() dto: CreateTimeProgrammeDto, @Req() req: Req_) {
    return this.programmes.create(req.user.tenantId, req.user, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.update delegates caller and tenant scope to its existing policy checks.',
  )
  @Patch(':id')
  @ApiOperation({
    summary: 'Change a programme, its team or set-up, or archive it',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTimeProgrammeDto,
    @Req() req: Req_,
  ) {
    return this.programmes.update(req.user.tenantId, req.user, id, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.setMemberRate delegates caller and tenant scope to its existing policy checks.',
  )
  @Put(':id/members/:employeeId/rate')
  @ApiOperation({ summary: 'Set a person’s rate on a programme' })
  setMemberRate(
    @Param('id') id: string,
    @Param('employeeId') employeeId: string,
    @Body() dto: SetTimeMemberRateDto,
    @Req() req: Req_,
  ) {
    return this.programmes.setMemberRate(
      req.user.tenantId,
      req.user,
      id,
      employeeId,
      dto.rate,
    );
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.addActivities delegates caller and tenant scope to its existing policy checks.',
  )
  @Post(':id/activities')
  @ApiOperation({ summary: 'Add activities to a programme' })
  addActivities(
    @Param('id') id: string,
    @Body() dto: AddTimeActivitiesDto,
    @Req() req: Req_,
  ) {
    return this.programmes.addActivities(req.user.tenantId, req.user, id, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.updateActivity delegates caller and tenant scope to its existing policy checks.',
  )
  @Patch(':id/activities/:activityId')
  @ApiOperation({ summary: 'Complete or reopen an activity' })
  updateActivity(
    @Param('id') id: string,
    @Param('activityId') activityId: string,
    @Body() dto: UpdateTimeActivityDto,
    @Req() req: Req_,
  ) {
    return this.programmes.setActivityCompleted(
      req.user.tenantId,
      req.user,
      id,
      activityId,
      dto.completed,
    );
  }

  @PermissionExempt(
    'service-policy',
    'TimeProgrammesController.removeActivity delegates caller and tenant scope to its existing policy checks.',
  )
  @Delete(':id/activities/:activityId')
  @ApiOperation({ summary: 'Delete an activity with no time against it' })
  removeActivity(
    @Param('id') id: string,
    @Param('activityId') activityId: string,
    @Req() req: Req_,
  ) {
    return this.programmes.removeActivity(
      req.user.tenantId,
      req.user,
      id,
      activityId,
    );
  }
}
