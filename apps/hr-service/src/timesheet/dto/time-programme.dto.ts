import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ProjectClientSource,
  TimeBillingMethod,
  TimeTrackingMethod,
} from '../../../prisma/generated/client';

/** May be left out, but not sent as null. */
const Optional = () => ValidateIf((_, value) => value !== undefined);
/** May be left out, or sent as null to clear it. */
const Clearable = () =>
  ValidateIf((_, value) => value !== undefined && value !== null);

const collapseWhitespace = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const collapseEach = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item: unknown) => collapseWhitespace({ value: item }))
    : value;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_MONEY = 9_999_999_999_999;
const MAX_HOURS = 9_999_999;

export class TimeClientRefDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  id!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: ProjectClientSource })
  @IsEnum(ProjectClientSource)
  source!: ProjectClientSource;
}

export class TimeBillingDto {
  @ApiProperty({ enum: TimeBillingMethod })
  @IsEnum(TimeBillingMethod)
  method!: TimeBillingMethod;

  @ApiPropertyOptional({ nullable: true })
  @Clearable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  fixedFee?: number | null;
}

export class TimeTrackingDto {
  @ApiProperty({ enum: TimeTrackingMethod })
  @IsEnum(TimeTrackingMethod)
  method!: TimeTrackingMethod;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_HOURS)
  hours!: number;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  cost!: number;

  @ApiProperty({ minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  alertPercent!: number;
}

export class TimeMemberRateDto {
  @ApiProperty()
  @IsString()
  @MaxLength(100)
  employeeId!: string;

  @ApiProperty({ description: '0 removes the rate' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  rate!: number;
}

export class SetTimeMemberRateDto {
  @ApiProperty({ description: '0 removes the rate' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  rate!: number;
}

class TimeProgrammeFieldsDto {
  @ApiPropertyOptional({ nullable: true })
  @Clearable()
  @ValidateNested()
  @Type(() => TimeClientRefDto)
  client?: TimeClientRefDto | null;

  @ApiPropertyOptional({ nullable: true })
  @Clearable()
  @IsString()
  @MaxLength(100)
  managerId?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @Optional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  memberIds?: string[];

  @ApiPropertyOptional({ nullable: true, example: '2026-01-31' })
  @Clearable()
  @Matches(DAY, { message: 'startDate must be a date as YYYY-MM-DD' })
  startDate?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-31' })
  @Clearable()
  @Matches(DAY, { message: 'endDate must be a date as YYYY-MM-DD' })
  endDate?: string | null;

  @ApiPropertyOptional()
  @Optional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  budget?: number;

  @ApiPropertyOptional()
  @Optional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_HOURS)
  estimatedHours?: number;

  @ApiPropertyOptional({ type: TimeBillingDto })
  @Optional()
  @ValidateNested()
  @Type(() => TimeBillingDto)
  billing?: TimeBillingDto;

  @ApiPropertyOptional({ type: TimeTrackingDto })
  @Optional()
  @ValidateNested()
  @Type(() => TimeTrackingDto)
  tracking?: TimeTrackingDto;
}

export class CreateTimeProgrammeDto extends TimeProgrammeFieldsDto {
  @ApiProperty({ maxLength: 200 })
  @Transform(collapseWhitespace)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({
    description: 'The project it was filled in from, if any',
  })
  @Optional()
  @IsString()
  @MaxLength(100)
  sourceProjectId?: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Activities it starts with',
  })
  @Optional()
  @Transform(collapseEach)
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  activities?: string[];

  @ApiPropertyOptional({ type: [TimeMemberRateDto] })
  @Optional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => TimeMemberRateDto)
  memberRates?: TimeMemberRateDto[];
}

export class UpdateTimeProgrammeDto extends TimeProgrammeFieldsDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @Optional()
  @Transform(collapseWhitespace)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsBoolean()
  isArchived?: boolean;
}

export class AddTimeActivitiesDto {
  @ApiProperty({ type: [String] })
  @Transform(collapseEach)
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(200, { each: true })
  names!: string[];
}

export class UpdateTimeActivityDto {
  @ApiProperty()
  @IsBoolean()
  completed!: boolean;
}
