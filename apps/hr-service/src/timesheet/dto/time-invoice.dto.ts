import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const collapseWhitespace = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class TimeInvoiceLineDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  programmeId!: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9_999_999_999_999)
  amount!: number;
}

/** What an invoice is, however it reaches Accounting. */
class TimeInvoiceBaseDto {
  @ApiProperty({
    description:
      'One id per submission. Sending it again returns the invoice already saved, never a second one.',
  })
  @IsUUID()
  submissionId!: string;

  @ApiProperty()
  @Transform(collapseWhitespace)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  number!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  clientId!: string;

  @ApiProperty({ example: '2026-01-31' })
  @Matches(DAY, { message: 'issueDate must be a date as YYYY-MM-DD' })
  issueDate!: string;

  @ApiProperty({ example: '2026-02-28' })
  @Matches(DAY, { message: 'dueDate must be a date as YYYY-MM-DD' })
  dueDate!: string;

  @ApiProperty({ type: [TimeInvoiceLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TimeInvoiceLineDto)
  lines!: TimeInvoiceLineDto[];
}

/** An invoice for a project management client: sent from here to Accounting as a draft. */
export class RaiseTimeInvoiceDto extends TimeInvoiceBaseDto {
  @ApiPropertyOptional({
    description:
      "The client's first invoice only: Accounting creates the client's entity under this type.",
  })
  @IsOptional()
  @IsUUID()
  entityTypeId?: string;

  @ApiProperty()
  @IsUUID()
  transactionTypeId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

/** Holds a number for a marketing client's invoice while marketing sends it to Accounting. */
export class ReserveTimeInvoiceDto extends TimeInvoiceBaseDto {
  @ApiProperty({ example: 'GHS' })
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a currency code' })
  currency!: string;
}

export class ConfirmTimeInvoiceDto {
  @ApiProperty({ description: 'The Accounting transaction marketing raised' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  transactionId!: string;
}

export class TimeInvoiceOptionsQueryDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  clientId!: string;
}
