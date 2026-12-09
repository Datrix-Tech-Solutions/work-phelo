import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { RecruitmentInterviewRecommendation } from '../../../prisma/generated/client';

export const MAX_INTERVIEW_QUESTIONS = 30;

export class InterviewQuestionDto {
  @ApiProperty({ description: 'The question that was asked', maxLength: 500 })
  @IsString()
  @MaxLength(500)
  question!: string;

  @ApiPropertyOptional({
    description: "The candidate's answer, or the interviewer's remark",
    maxLength: 4000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  answer?: string | null;
}

/** An interviewer's own notes. Always replaces what they had saved. */
export class SaveInterviewNotesDto {
  @ApiProperty({
    type: [InterviewQuestionDto],
    maxItems: MAX_INTERVIEW_QUESTIONS,
    description: 'Questions asked, in order. Blank rows are dropped.',
  })
  @IsArray()
  @ArrayMaxSize(MAX_INTERVIEW_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => InterviewQuestionDto)
  questions!: InterviewQuestionDto[];

  @ApiPropertyOptional({ maxLength: 8000 })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  notes?: string | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number | null;

  @ApiPropertyOptional({
    enum: RecruitmentInterviewRecommendation,
    nullable: true,
  })
  @IsOptional()
  @IsEnum(RecruitmentInterviewRecommendation)
  recommendation?: RecruitmentInterviewRecommendation | null;
}
