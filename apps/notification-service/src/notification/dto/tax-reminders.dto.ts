import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class TaxReminderRecipientDto {
  @IsString() @MaxLength(100) userId!: string;
  @IsEmail() email!: string;
  @IsString() @MaxLength(100) firstName!: string;
}

export class TaxReminderTaxDto {
  @IsString() @MaxLength(100) taxTypeId!: string;
  @IsString() @MaxLength(50) code!: string;
  @IsString() @MaxLength(200) name!: string;
  @Matches(DAY) periodStart!: string;
  @Matches(DAY) periodEnd!: string;
  @Matches(DAY) dueDate!: string;
  @IsBoolean() dueToday!: boolean;
  @IsString() @MaxLength(10) currency!: string;
  @IsString() @MaxLength(40) amount!: string;
}

export class TaxRemindersDto {
  @IsString() @MaxLength(100) tenantId!: string;
  @IsString() @MaxLength(200) tenantName!: string;
  @IsString() @MaxLength(100) tenantSlug!: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => TaxReminderRecipientDto)
  recipients!: TaxReminderRecipientDto[];

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TaxReminderTaxDto)
  taxes!: TaxReminderTaxDto[];
}
