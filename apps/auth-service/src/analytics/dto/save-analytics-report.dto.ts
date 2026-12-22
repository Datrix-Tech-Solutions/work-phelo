import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  MAX_BLOCKS_PER_REPORT,
  REPORT_TYPES,
  ReportBlockDto,
  ReportLevelFilterDto,
  ReportPeriodDto,
  ReportType,
} from '@work-phelo/report-engine';

export const REPORT_VISIBILITIES = ['PRIVATE', 'EVERYONE'] as const;
export type ReportVisibility = (typeof REPORT_VISIBILITIES)[number];

export class SaveAnalyticsReportDto {
  @ApiProperty({ example: 'Monthly business performance' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    enum: REPORT_VISIBILITIES,
    default: 'PRIVATE',
    description:
      'PRIVATE: only the author can see it, admins included. EVERYONE: anyone with Analytics access can open it.',
  })
  @IsOptional()
  @IsIn(REPORT_VISIBILITIES)
  visibility?: ReportVisibility;

  @ApiProperty({ enum: REPORT_TYPES })
  @IsIn(REPORT_TYPES)
  type!: ReportType;

  @ApiPropertyOptional({ type: ReportPeriodDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportPeriodDto)
  period?: ReportPeriodDto;

  @ApiPropertyOptional({
    type: [ReportLevelFilterDto],
    description:
      'Filters for the whole report, by shared dimension. Each reaches only the analyses whose data has that dimension.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ReportLevelFilterDto)
  filters?: ReportLevelFilterDto[];

  @ApiProperty({
    type: [ReportBlockDto],
    description:
      'One block for a table report; one or more for a chart report. Each may use any module’s dataset.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BLOCKS_PER_REPORT)
  @ValidateNested({ each: true })
  @Type(() => ReportBlockDto)
  blocks!: ReportBlockDto[];
}

export class UpdateAnalyticsReportDto extends PartialType(
  SaveAnalyticsReportDto,
) {}
