import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ApprovalCodeService } from './approval-code.service';
import {
  StartApprovalChallengeDto,
  VerifyApprovalChallengeDto,
} from './dto/approval-challenge.dto';
import { InternalServiceAuthGuard } from './guards/internal-service-auth.guard';

// Every call comes from one service address, so the per-address limit would be
// shared by all companies. The service limits codes per user instead.
@ApiTags('Internal Approval Codes')
@Controller('internal/tenants/:tenantId/approval-challenges')
@UseGuards(InternalServiceAuthGuard)
@SkipThrottle({ short: true, medium: true })
export class ApprovalCodeInternalController {
  constructor(private readonly codes: ApprovalCodeService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Email a user a code to confirm an approval' })
  start(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: StartApprovalChallengeDto,
  ) {
    return this.codes.start(tenantId, dto);
  }

  @Post('verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check and use up an approval code' })
  verify(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: VerifyApprovalChallengeDto,
  ) {
    return this.codes.verify(tenantId, dto);
  }
}
