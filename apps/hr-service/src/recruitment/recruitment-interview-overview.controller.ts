import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Permission } from '@work-phelo/config';
import { RequestUser } from '@work-phelo/types';
import { Request } from 'express';
import { RequireFeature } from '../auth/decorators/feature.decorator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { FeatureGuard } from '../auth/guards/feature.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import {
  QueryInterviewOverviewDto,
  QueryInterviewQuestionBankDto,
} from './dto/interview-overview.dto';
import { RecruitmentInterviewOverviewService } from './recruitment-interview-overview.service';

@ApiTags('HR Recruitment - Interviews')
@Controller('recruitment/interviews')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'recruitment')
@RequirePermissions(Permission.READ_RECRUITMENT_CANDIDATES)
@ApiBearerAuth('access-token')
@ApiBadRequestResponse({ description: 'Invalid query or identifier' })
@ApiUnauthorizedResponse({ description: 'Authentication required' })
@ApiForbiddenResponse({ description: 'Candidate VIEW permission required' })
export class RecruitmentInterviewOverviewController {
  constructor(private readonly overview: RecruitmentInterviewOverviewService) {}

  @Get('vacancies')
  @ApiOperation({
    summary: 'Job openings that have interviews',
    description:
      'One row per job opening with its candidate, upcoming and completed interview counts and the next interview. Paginated.',
  })
  @ApiOkResponse({ description: 'Paginated job openings with interviews' })
  listVacancies(
    @Query() query: QueryInterviewOverviewDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.overview.listVacancies(req.user.tenantId, query);
  }

  @Get('vacancies/:vacancyId/candidates')
  @ApiOperation({
    summary: 'Candidates with interviews under one job opening',
    description:
      'One row per candidate with their upcoming and completed interview counts and the next interview. Paginated.',
  })
  @ApiOkResponse({ description: 'Paginated candidates with interviews' })
  @ApiNotFoundResponse({ description: 'Job opening not found in this tenant' })
  listVacancyCandidates(
    @Param('vacancyId', ParseUUIDPipe) vacancyId: string,
    @Query() query: QueryInterviewOverviewDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.overview.listVacancyCandidates(
      req.user.tenantId,
      vacancyId,
      query,
    );
  }

  @Get('question-bank')
  @ApiOperation({
    summary: 'Questions already asked for a job opening',
    description:
      'Distinct questions interviewers submitted for this job opening, for the question dropdown. Unsent drafts are never included.',
  })
  @ApiOkResponse({ description: 'Question list' })
  questionBank(
    @Query() query: QueryInterviewQuestionBankDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.overview.questionBank(req.user.tenantId, query.vacancyId);
  }
}
