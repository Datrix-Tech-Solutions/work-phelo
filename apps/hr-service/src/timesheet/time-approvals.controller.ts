import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
import { TimeApprovalsService } from './time-approvals.service';
import {
  DecideApprovalDto,
  ListApprovalsQueryDto,
  SetApprovalFrequencyDto,
  SubmitTimeDto,
} from './dto/time-approval.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet approvals')
@Controller('timesheet/approvals')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeApprovalsController {
  constructor(private readonly approvals: TimeApprovalsService) {}

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.settings is the same for everyone in the company.',
  )
  @Get('settings')
  @ApiOperation({ summary: 'How often time is submitted for approval' })
  settings(@Req() req: Req_) {
    return this.approvals.settings(req.user.tenantId);
  }

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.setFrequency delegates caller and tenant scope to its existing policy checks.',
  )
  @Put('settings')
  @ApiOperation({ summary: 'Set how often time is submitted for approval' })
  setFrequency(@Body() dto: SetApprovalFrequencyDto, @Req() req: Req_) {
    return this.approvals.setFrequency(req.user.tenantId, req.user, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List submitted time visible to the current user' })
  findAll(@Query() query: ListApprovalsQueryDto, @Req() req: Req_) {
    return this.approvals.findAll(req.user.tenantId, req.user, query);
  }

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.submit delegates caller and tenant scope to its existing policy checks.',
  )
  @Post('submit')
  @ApiOperation({ summary: 'Submit your own time that is not submitted yet' })
  submit(@Body() dto: SubmitTimeDto, @Req() req: Req_) {
    return this.approvals.submit(req.user.tenantId, req.user, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.approve delegates caller and tenant scope to its existing policy checks.',
  )
  @Post(':id/approve')
  @ApiOperation({ summary: 'Approve submitted time' })
  approve(@Param('id') id: string, @Req() req: Req_) {
    return this.approvals.decide(req.user.tenantId, req.user, id, 'APPROVED');
  }

  @PermissionExempt(
    'service-policy',
    'TimeApprovalsController.reject delegates caller and tenant scope to its existing policy checks.',
  )
  @Post(':id/reject')
  @ApiOperation({
    summary: 'Reject submitted time, giving it back to its owner',
  })
  reject(
    @Param('id') id: string,
    @Body() dto: DecideApprovalDto,
    @Req() req: Req_,
  ) {
    return this.approvals.decide(
      req.user.tenantId,
      req.user,
      id,
      'REJECTED',
      dto.reason,
    );
  }
}
