import {
  Body,
  Controller,
  Get,
  Param,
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
import { TimeClientsService } from './time-clients.service';
import { SaveTimeClientProfileDto } from './dto/time-client.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet donors and clients')
@Controller('timesheet/clients')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeClientsController {
  constructor(private readonly clients: TimeClientsService) {}

  @PermissionExempt(
    'service-policy',
    'TimeClientsController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List the details saved for donors and clients' })
  findAll(@Req() req: Req_) {
    return this.clients.findAll(req.user.tenantId, req.user);
  }

  @PermissionExempt(
    'service-policy',
    'TimeClientsController.save delegates caller and tenant scope to its existing policy checks.',
  )
  @Put(':clientId')
  @ApiOperation({
    summary: 'Save details for a donor or client, or archive it',
  })
  save(
    @Param('clientId') clientId: string,
    @Body() dto: SaveTimeClientProfileDto,
    @Req() req: Req_,
  ) {
    return this.clients.save(req.user.tenantId, req.user, clientId, dto);
  }
}
