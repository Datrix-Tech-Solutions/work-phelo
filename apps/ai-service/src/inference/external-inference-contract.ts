import type { AuthorizedGuidance } from './approved-guidance-input';
import type { ProviderErrorCode, SubmissionState } from './provider-error';

export type ExternalInferenceRequest = Readonly<{
  input: AuthorizedGuidance['input'];
  model: string;
  maxOutputTokens: number;
  deadlineAtMs: number;
  signal: AbortSignal;
}>;

type UnknownAccounting = Readonly<{ status: 'unknown' }>;

export type InferenceTokenUsage =
  | UnknownAccounting
  | Readonly<{ status: 'reported'; inputTokens: number; outputTokens: number }>;

export type InferenceReportedCost =
  | UnknownAccounting
  | Readonly<{ status: 'reported'; currency: string; amountMicros: number }>;

export type ExternalInferenceErrorCode = ProviderErrorCode | 'RATE_LIMITED';

export type ExternalInferenceFailure = Readonly<{
  status: 'denied';
  code: ExternalInferenceErrorCode;
  submissionState: SubmissionState;
}>;

export type ExternalInferenceResponse =
  | Readonly<{
      status: 'completed';
      text: string;
      usage: InferenceTokenUsage;
      cost: InferenceReportedCost;
    }>
  | Readonly<{ status: 'failed'; code: ExternalInferenceErrorCode }>;

export interface ExternalInferenceAdapter {
  readonly provider: string;
  readonly model: string;
  // Submit once. The coordinator owns authorization, uncertainty and any reservation.
  readonly submit: (request: ExternalInferenceRequest) => Promise<ExternalInferenceResponse>;
}
