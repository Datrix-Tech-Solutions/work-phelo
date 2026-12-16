import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MarketingCalendarProvider } from '../../../prisma/generated/client';

export class StartCalendarConnectionDto {
  @ApiProperty({ enum: MarketingCalendarProvider })
  @IsEnum(MarketingCalendarProvider)
  provider: MarketingCalendarProvider;
}

export class CompleteCalendarConnectionDto {
  @ApiProperty({ description: 'The code the provider returned.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  code: string;

  @ApiProperty({ description: 'The state the provider returned, unchanged.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  state: string;
}
