import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MarketingFleetServiceKind } from '../../../prisma/generated/client';

const MAX_COST = 999_999_999_999.99;
const MAX_ODOMETER = 10_000_000;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
/** Blank text means "not given". */
const blankToUndefined = ({ value }: { value: unknown }) => {
  const trimmed = trim({ value });
  return trimmed === '' ? undefined : trimmed;
};

export class CreateFleetServiceRecordDto {
  @ApiProperty({ enum: MarketingFleetServiceKind })
  @IsEnum(MarketingFleetServiceKind)
  kind!: MarketingFleetServiceKind;

  @ApiProperty({
    example: '2026-12-01',
    description: 'The day the work was done. Not in the future.',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use the format YYYY-MM-DD' })
  @IsISO8601({ strict: true })
  serviceDate!: string;

  @ApiProperty({
    example: 350.5,
    description: 'What the work cost. Zero is allowed (warranty work).',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_COST)
  cost!: number;

  @ApiPropertyOptional({ example: 'Oil and filter change' })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: 'Kwik Fit Garage' })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(120)
  vendor?: string;

  @ApiPropertyOptional({ example: 46000, description: 'Odometer in km.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ODOMETER)
  odometer?: number;
}

export class QueryFleetServiceRecordsDto {
  @ApiPropertyOptional({ enum: MarketingFleetServiceKind })
  @IsOptional()
  @IsEnum(MarketingFleetServiceKind)
  kind?: MarketingFleetServiceKind;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
