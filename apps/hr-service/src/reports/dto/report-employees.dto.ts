import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ReportPeriodDto } from './report-period.dto';

export class ReportEmployeesDto {
  @ApiProperty({ example: 'leave' })
  @IsString()
  @MaxLength(64)
  dataset!: string;

  @ApiPropertyOptional({ type: ReportPeriodDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportPeriodDto)
  period?: ReportPeriodDto;
}
