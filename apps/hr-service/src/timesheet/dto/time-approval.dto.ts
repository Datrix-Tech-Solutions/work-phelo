import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const APPROVAL_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;

export class SetApprovalFrequencyDto {
  @ApiProperty({ enum: APPROVAL_FREQUENCIES })
  @IsIn(APPROVAL_FREQUENCIES)
  frequency!: (typeof APPROVAL_FREQUENCIES)[number];
}

export class DecideApprovalDto {
  @ApiPropertyOptional({
    description:
      'Why the time was rejected. Required to reject, and not kept for an approval',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class SubmitTimeDto {
  @ApiProperty({
    example: '2026-01-01',
    description:
      'The first day to submit from. Whole periods are submitted, so it may reach back further',
  })
  @Matches(DAY, { message: 'from must be a date as YYYY-MM-DD' })
  from!: string;

  @ApiProperty({ example: '2026-01-31' })
  @Matches(DAY, { message: 'to must be a date as YYYY-MM-DD' })
  to!: string;
}

export class ListApprovalsQueryDto {
  @ApiPropertyOptional({
    enum: ['pending', 'history'],
    description: 'Waiting for a decision, or decided',
  })
  @IsOptional()
  @IsIn(['pending', 'history'])
  status?: 'pending' | 'history';

  @ApiPropertyOptional({
    description: 'Only your own, even if you may see everyone’s',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean;
}

export class TimeReportQueryDto {
  @ApiProperty({ example: '2026-01-01' })
  @Matches(DAY, { message: 'from must be a date as YYYY-MM-DD' })
  from!: string;

  @ApiProperty({ example: '2026-01-31' })
  @Matches(DAY, { message: 'to must be a date as YYYY-MM-DD' })
  to!: string;
}
