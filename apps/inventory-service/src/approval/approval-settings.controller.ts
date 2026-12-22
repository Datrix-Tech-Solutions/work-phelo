import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequestUser } from '@work-phelo/types';
import { RequireModule } from '../auth/decorators/module.decorator';
import { PermissionExempt } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { ApprovalSettingsDto } from '../inventory.dto';
import { ApprovalCodeService } from './approval-code.service';

type UserRequest = { user: RequestUser };

// Only an admin: whoever merely approves must not be able to drop their own check.
function assertAdmin(user: RequestUser) {
  if (user.role !== 'TENANT_ADMIN' && user.role !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Only a company admin can change this setting.');
  }
}

@ApiTags('Inventory - Approval settings')
@ApiBearerAuth('access-token')
@Controller('approval-settings')
@UseGuards(JwtAuthGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
@PermissionExempt(
  'service-policy',
  'Anyone in the module may read whether codes are needed; changes are admin only.',
)
export class ApprovalSettingsController {
  constructor(private readonly codes: ApprovalCodeService) {}

  @Get()
  @ApiOperation({ summary: 'Whether approvals need an emailed code' })
  get(@Req() req: UserRequest) {
    return this.codes.settings(req.user.tenantId);
  }

  @Post('approval-code')
  @HttpCode(200)
  @ApiOperation({ summary: 'Email an admin the code needed to turn codes off' })
  sendCode(@Req() req: UserRequest) {
    assertAdmin(req.user);
    return this.codes.sendForSetting(req.user);
  }

  @Put()
  @ApiOperation({ summary: 'Turn approval codes on or off' })
  change(@Req() req: UserRequest, @Body() dto: ApprovalSettingsDto) {
    assertAdmin(req.user);
    return this.codes.changeSetting(req.user, dto.requireCode, dto);
  }
}
