import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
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
import { SaveInterviewNotesDto } from './dto/interview-notes.dto';
import { RecruitmentInterviewNotesService } from './recruitment-interview-notes.service';

@ApiTags('HR Recruitment - Interviews')
@Controller('recruitment/candidates/:candidateId/interviews/:interviewId')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'recruitment')
@ApiBearerAuth('access-token')
@ApiParam({ name: 'candidateId', description: 'Recruitment application UUID' })
@ApiParam({ name: 'interviewId', description: 'Interview UUID' })
@ApiBadRequestResponse({ description: 'Invalid identifier or notes' })
@ApiUnauthorizedResponse({ description: 'Authentication required' })
@ApiForbiddenResponse({
  description: 'Permission missing, or not an interviewer on this interview',
})
@ApiNotFoundResponse({ description: 'Interview not found in this tenant' })
export class RecruitmentInterviewNotesController {
  constructor(private readonly notes: RecruitmentInterviewNotesService) {}

  @Get('notes')
  @RequirePermissions(Permission.READ_RECRUITMENT_CANDIDATES)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Interview notes: your own, and everyone’s once completed',
    description:
      'Returns your own notes, how many interviewers have submitted, and who. Other interviewers’ notes and the final rating are only returned once the interview is COMPLETED.',
  })
  @ApiOkResponse({ description: 'Interview notes' })
  getNotes(
    @Param('candidateId', ParseUUIDPipe) candidateId: string,
    @Param('interviewId', ParseUUIDPipe) interviewId: string,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.notes.getNotes(
      req.user.tenantId,
      req.user,
      candidateId,
      interviewId,
    );
  }

  @Put('my-notes')
  @RequirePermissions(Permission.SCHEDULE_RECRUITMENT_INTERVIEW)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Save your draft interview notes',
    description:
      'Replaces your saved notes. Only an interviewer assigned to a scheduled interview can write, and only until they submit.',
  })
  @ApiBody({ type: SaveInterviewNotesDto })
  @ApiOkResponse({ description: 'Draft saved' })
  @ApiConflictResponse({
    description: 'The interview is not scheduled, or you already submitted',
  })
  saveMyNotes(
    @Param('candidateId', ParseUUIDPipe) candidateId: string,
    @Param('interviewId', ParseUUIDPipe) interviewId: string,
    @Body() dto: SaveInterviewNotesDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.notes.saveMyNotes(
      req.user.tenantId,
      req.user,
      candidateId,
      interviewId,
      dto,
    );
  }

  @Post('my-notes/submit')
  @HttpCode(200)
  @RequirePermissions(Permission.SCHEDULE_RECRUITMENT_INTERVIEW)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Submit your interview notes',
    description:
      'Saves and locks your notes. When the last assigned interviewer submits, the interview is completed and everyone’s notes are merged.',
  })
  @ApiBody({ type: SaveInterviewNotesDto })
  @ApiOkResponse({ description: 'Notes submitted' })
  @ApiConflictResponse({
    description: 'The interview is not scheduled, or you already submitted',
  })
  submitMyNotes(
    @Param('candidateId', ParseUUIDPipe) candidateId: string,
    @Param('interviewId', ParseUUIDPipe) interviewId: string,
    @Body() dto: SaveInterviewNotesDto,
    @Req() req: Request & { user: RequestUser },
  ) {
    return this.notes.submitMyNotes(
      req.user.tenantId,
      req.user,
      candidateId,
      interviewId,
      dto,
    );
  }
}
