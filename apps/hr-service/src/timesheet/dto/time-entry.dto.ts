import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** May be left out, but not sent as null. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

const collapseWhitespace = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class TimeEntryDto {
  @ApiPropertyOptional({
    description: 'An entry being changed; it must also be listed in `replaces`',
  })
  @Optional()
  @IsString()
  @MaxLength(100)
  id?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  programmeId!: string;

  @ApiProperty({ description: 'One new to the programme is added to it' })
  @Transform(collapseWhitespace)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  activity!: string;

  @ApiProperty({ example: '09:00' })
  @Matches(TIME, { message: 'startTime must be a time as HH:MM' })
  startTime!: string;

  @ApiProperty({ example: '10:30' })
  @Matches(TIME, { message: 'endTime must be a time as HH:MM' })
  endTime!: string;
}

export class SaveTimeEntriesDto {
  @ApiProperty({ example: '2026-01-31' })
  @Matches(DAY, { message: 'date must be a date as YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ type: [TimeEntryDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TimeEntryDto)
  entries!: TimeEntryDto[];

  @ApiPropertyOptional({
    type: [String],
    description:
      'Your entries these take the place of; one no longer listed is removed',
  })
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  replaces?: string[];
}

export class ListTimeEntriesQueryDto {
  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(DAY, { message: 'from must be a date as YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-01-31' })
  @IsOptional()
  @Matches(DAY, { message: 'to must be a date as YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  programmeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employeeId?: string;

  @ApiPropertyOptional({
    description: 'Only this many, the most recently added first',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  latest?: number;
}

export class SetTimeLocksDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  employeeIds!: string[];

  @ApiProperty({ type: [String], example: ['2026-01-31'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(366)
  @Matches(DAY, { each: true, message: 'days must be dates as YYYY-MM-DD' })
  days!: string[];

  @ApiProperty()
  @IsBoolean()
  locked!: boolean;
}
