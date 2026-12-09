import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RevokeLeaveRequestDto {
  @ApiProperty({
    description:
      'Why the approved leave is being ended. The cut-off day is always the day of the request.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}
