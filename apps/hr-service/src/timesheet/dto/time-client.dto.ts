import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsString, MaxLength, ValidateIf } from 'class-validator';

/** May be left out, but not sent as null; an empty string clears the detail. */
const Optional = () => ValidateIf((_, value) => value !== undefined);

export class SaveTimeClientProfileDto {
  @ApiPropertyOptional()
  @Optional()
  @IsString()
  @MaxLength(100)
  businessType?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsString()
  @MaxLength(200)
  contactPerson?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsBoolean()
  archived?: boolean;
}
