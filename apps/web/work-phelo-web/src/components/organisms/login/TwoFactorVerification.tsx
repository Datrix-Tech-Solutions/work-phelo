'use client';

import { FormEvent, useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { OtpInput } from '@/components/atoms/OtpInput';
import { AuthCard } from '@/components/organisms/login/AuthCard';
import { useResendLoginCode, useVerifyLoginCode } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';
import { LoginChallenge } from '@/types/auth';

const CODE_LENGTH = 6;
const emptyCode = () => Array<string>(CODE_LENGTH).fill('');

interface TwoFactorVerificationProps {
  tenantSlug?: string;
  challenge: LoginChallenge;
  onVerified: () => void;
  onCancel: () => void;
}

/** Email OTP step: the session is only created once the server accepts the code. */
export function TwoFactorVerification({
  tenantSlug,
  challenge,
  onVerified,
  onCancel,
}: TwoFactorVerificationProps) {
  const toast = useToast();
  const [digits, setDigits] = useState(emptyCode);
  const [error, setError] = useState<string | null>(null);
  const { mutate: verify, isPending } = useVerifyLoginCode();
  const { mutate: resend, isPending: isResending } = useResendLoginCode();
  const { challengeToken, maskedEmail } = challenge;
  const complete = digits.every(Boolean);

  const submit = (code: string) => {
    if (isPending) return;
    setError(null);
    verify(
      { challengeToken, code },
      {
        onSuccess: onVerified,
        onError: (err) => {
          const message = extractError(err, 'We could not check your code. Please try again.');
          // The server answers 410 when this sign-in can no longer be finished.
          if ((err as { response?: { status?: number } }).response?.status === 410) {
            toast.error(message);
            onCancel();
            return;
          }
          setError(message);
          setDigits(emptyCode());
        },
      },
    );
  };

  // Verifies as soon as the last box is filled; the button stays for trying again.
  const handleChange = (next: string[]) => {
    setDigits(next);
    setError(null);
    if (!complete && next.every(Boolean)) submit(next.join(''));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (complete) submit(digits.join(''));
  };

  const handleResend = () => {
    setError(null);
    resend(
      { challengeToken },
      {
        onSuccess: () => {
          setDigits(emptyCode());
          toast.success(`A new code has been sent to ${maskedEmail}`);
        },
        onError: (err) => toast.error(extractError(err, 'Failed to resend code')),
      },
    );
  };

  return (
    <AuthCard
      title="Verify it's you"
      tenantSlug={tenantSlug}
      subtitle={`Enter the six-digit code we sent to ${maskedEmail}.`}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <OtpInput digits={digits} onChange={handleChange} />
        {error && (
          <p role="alert" className="text-center text-xs text-red-500">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={!complete}
          isLoading={isPending}
          loadingText="Verifying..."
          className="w-full"
        >
          Verify and continue
        </Button>
      </form>

      <div className="mt-4 flex flex-col items-center gap-2 text-xs">
        <p className="text-foreground/55">
          Didn&apos;t receive a code?{' '}
          <button
            type="button"
            onClick={handleResend}
            disabled={isResending}
            className="font-medium text-foreground/85 hover:underline disabled:opacity-50"
          >
            {isResending ? 'Resending...' : 'Resend'}
          </button>
        </p>
        <button type="button" onClick={onCancel} className="text-foreground/60 hover:underline">
          Back to sign in
        </button>
      </div>
    </AuthCard>
  );
}
