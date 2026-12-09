import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';

export class ReviewLeaveRequestDto {
  @IsEnum(['APPROVED', 'REJECTED']) action!: 'APPROVED' | 'REJECTED';
  @IsOptional() @IsString() note?: string;
  /** Approving past the days accrued so far is refused with EXCEEDS_ACCRUED unless this is true. */
  @IsOptional() @IsBoolean() confirmExceedsAccrued?: boolean;
}
