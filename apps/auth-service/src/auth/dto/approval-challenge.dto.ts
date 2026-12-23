import { IsString, IsUUID, Matches, MaxLength } from 'class-validator';

class ApprovalSubjectDto {
  @IsUUID()
  userId!: string;

  @IsString()
  @MaxLength(60)
  action!: string;

  @IsUUID()
  subjectId!: string;

  @IsString()
  @MaxLength(60)
  subjectVersion!: string;
}

export class StartApprovalChallengeDto extends ApprovalSubjectDto {
  /** What the email says the code is for, e.g. "approve purchase order PO-0001". */
  @IsString()
  @MaxLength(120)
  subject!: string;
}

export class VerifyApprovalChallengeDto extends ApprovalSubjectDto {
  @Matches(/^[a-f0-9]{64}$/)
  challengeToken!: string;

  @Matches(/^\d{6}$/)
  code!: string;
}
