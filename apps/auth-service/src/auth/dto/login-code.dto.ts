import { IsString, Matches } from 'class-validator';

export class ResendLoginCodeDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  challengeToken!: string;
}

export class VerifyLoginCodeDto extends ResendLoginCodeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Enter the six-digit code.' })
  code!: string;
}
