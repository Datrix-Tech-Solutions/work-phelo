import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  AGGREGATIONS,
  Aggregation,
  CHART_TYPES,
  ChartType,
  GRANULARITIES,
  Granularity,
  LAYOUT_HEIGHTS,
  LAYOUT_PLACES,
  LayoutHeight,
  NUMBER_FORMATS,
  NumberFormat,
  LayoutPlaces,
  MAX_CHART_MEASURES,
  MAX_PIVOT_VALUES,
  MAX_TABLE_COLUMNS,
} from '../engine';
import { FILTER_OPS, FilterOp } from '../filters';

export class ReportSortDto {
  @ApiProperty({ example: 'hireDate' })
  @IsString()
  @MaxLength(64)
  field!: string;

  @ApiProperty({ enum: ['asc', 'desc'] })
  @IsIn(['asc', 'desc'])
  direction!: 'asc' | 'desc';
}

export class ReportGroupByDto {
  @ApiProperty({ example: 'department' })
  @IsString()
  @MaxLength(64)
  field!: string;

  @ApiPropertyOptional({ enum: GRANULARITIES })
  @IsOptional()
  @IsIn(GRANULARITIES)
  granularity?: Granularity;
}

export class ReportMeasureDto {
  @ApiProperty({
    example: 'totalDays',
    description: '"__count" counts records; otherwise a number field of the dataset.',
  })
  @IsString()
  @MaxLength(64)
  field!: string;

  @ApiProperty({ enum: AGGREGATIONS })
  @IsIn(AGGREGATIONS)
  aggregation!: Aggregation;
}

export class ReportPivotDto {
  @ApiProperty({
    type: ReportGroupByDto,
    description: 'Down the side. The field "__employee" gives a row each.',
  })
  @IsDefined()
  @ValidateNested()
  @Type(() => ReportGroupByDto)
  rows!: ReportGroupByDto;

  @ApiPropertyOptional({ type: ReportGroupByDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportGroupByDto)
  columns?: ReportGroupByDto;

  @ApiPropertyOptional({
    type: ReportMeasureDto,
    description: 'The one value of the summary. Use `values` for several.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportMeasureDto)
  value?: ReportMeasureDto;

  @ApiPropertyOptional({
    type: [ReportMeasureDto],
    description:
      'Several values, side by side. Only without `columns`. Give `value` or `values`, not both.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PIVOT_VALUES)
  @ValidateNested({ each: true })
  @Type(() => ReportMeasureDto)
  values?: ReportMeasureDto[];
}

export class ReportScatterDto {
  @ApiProperty()
  @IsString()
  @MaxLength(64)
  x!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(64)
  y!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  label?: string;
}

export class ReportFilterDto {
  @ApiProperty({ example: 'department' })
  @IsString()
  @MaxLength(64)
  field!: string;

  @ApiPropertyOptional({
    enum: FILTER_OPS,
    description:
      'How the values are compared. "in" (is any of) when not given. Filters combine with AND.',
  })
  @IsOptional()
  @IsIn(FILTER_OPS)
  op?: FilterOp;

  @ApiProperty({ type: [String], example: ['Finance', 'Sales'] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  values!: string[];
}

export class ReportBlockLayoutDto {
  @ApiPropertyOptional({ enum: LAYOUT_PLACES, description: 'Width on the canvas, in places.' })
  @IsOptional()
  @IsIn(LAYOUT_PLACES)
  places?: LayoutPlaces;

  @ApiPropertyOptional({ enum: LAYOUT_HEIGHTS, description: 'Height on the canvas, in pixels.' })
  @IsOptional()
  @IsIn(LAYOUT_HEIGHTS)
  height?: LayoutHeight;
}

export class ReportBlockDisplayDto {
  @ApiPropertyOptional({ enum: NUMBER_FORMATS })
  @IsOptional()
  @IsIn(NUMBER_FORMATS)
  numberFormat?: NumberFormat;
}

/** One table or one chart. Its rules are checked against the catalog in report-engine.ts. */
export class ReportBlockDto {
  @ApiPropertyOptional({
    example: '0b6f1c9e-1f3a-4a52-9a53-3c1d2f7d9b10',
    description: 'Names this analysis within its report. Not used to run it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @ApiPropertyOptional({ type: ReportBlockLayoutDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportBlockLayoutDto)
  layout?: ReportBlockLayoutDto;

  @ApiPropertyOptional({ type: ReportBlockDisplayDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportBlockDisplayDto)
  display?: ReportBlockDisplayDto;

  @ApiProperty({ example: 'leave' })
  @IsString()
  @MaxLength(64)
  dataset!: string;

  @ApiPropertyOptional({ example: 'Leave days by department' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TABLE_COLUMNS)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  columns?: string[];

  @ApiPropertyOptional({ type: ReportSortDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportSortDto)
  sort?: ReportSortDto;

  @ApiPropertyOptional({
    type: ReportPivotDto,
    description: 'Table blocks only: sum the records up instead of listing them.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportPivotDto)
  pivot?: ReportPivotDto;

  @ApiPropertyOptional({ enum: CHART_TYPES })
  @IsOptional()
  @IsIn(CHART_TYPES)
  chartType?: ChartType;

  @ApiPropertyOptional({ type: ReportGroupByDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportGroupByDto)
  groupBy?: ReportGroupByDto;

  @ApiPropertyOptional({ type: [ReportMeasureDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CHART_MEASURES)
  @ValidateNested({ each: true })
  @Type(() => ReportMeasureDto)
  measures?: ReportMeasureDto[];

  @ApiPropertyOptional({ type: ReportScatterDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReportScatterDto)
  scatter?: ReportScatterDto;

  @ApiPropertyOptional({ type: [ReportFilterDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ReportFilterDto)
  filters?: ReportFilterDto[];
}

/**
 * A filter set once for a whole report. It names a shared dimension (for example `department`),
 * not a field, and reaches only the datasets that list that dimension.
 */
export class ReportLevelFilterDto {
  @ApiProperty({ example: 'department' })
  @IsString()
  @MaxLength(64)
  dimension!: string;

  @ApiPropertyOptional({ enum: ['in', 'notIn'] })
  @IsOptional()
  @IsIn(['in', 'notIn'])
  op?: 'in' | 'notIn';

  @ApiProperty({ type: [String], example: ['Finance'] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  values!: string[];
}
