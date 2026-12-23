'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { OtpInput } from '@/components/atoms/OtpInput';
import { Modal } from '@/components/organisms/shared/Modal';
import type { ApprovalChallenge, ApprovalProof } from '@/hooks/inventory/useApprovalVerification';
import { extractError } from '@/lib/extractError';

const CODE_LENGTH = 6;
const emptyCode = () => Array<string>(CODE_LENGTH).fill('');

interface ApprovalVerificationModalProps {
  title: string;
  /** What the code is for, e.g. "approve PO-0001". */
  purpose: string;
  confirmLabel: string;
  /** Null until the code has been sent. */
  challenge: ApprovalChallenge | null;
  isSending: boolean;
  onResend: () => void;
  onSubmit: (proof: ApprovalProof) => Promise<void>;
  onFailed: (err: unknown) => void;
  onClose: () => void;
}

/** The email code step between clicking Approve and the approval being sent. */
export function ApprovalVerificationModal({
  title,
  purpose,
  confirmLabel,
  challenge,
  isSending,
  onResend,
  onSubmit,
  onFailed,
  onClose,
}: ApprovalVerificationModalProps) {
  const [digits, setDigits] = useState(emptyCode);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const complete = digits.every(Boolean);

  // Modal locks page scrolling but doesn't release it when removed while still open.
  useEffect(
    () => () => {
      document.body.style.overflow = '';
    },
    [],
  );

  const submit = async (code: string) => {
    if (isSubmitting || !challenge) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await onSubmit({ challengeToken: challenge.challengeToken, code });
      onClose();
    } catch (err) {
      // 422 is a wrong code and 410 a spent one: both are put right here.
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 422 || status === 410) {
        setError(extractError(err, 'That code was not accepted'));
        setDigits(emptyCode());
        setIsSubmitting(false);
        return;
      }
      onClose();
      onFailed(err);
    }
  };

  // Verifies as soon as the last box is filled.
  const handleChange = (next: string[]) => {
    setDigits(next);
    setError(null);
    if (!complete && next.every(Boolean)) void submit(next.join(''));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (complete) void submit(digits.join(''));
  };

  // The approval is already on its way once submitting, so it can't be backed out of.
  const close = () => {
    if (!isSubmitting) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={close}
      title={title}
      description={
        challenge
          ? `Enter the six-digit code we sent to ${challenge.maskedEmail} to ${purpose}.`
          : `Sending a code to your email to ${purpose}...`
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 pt-4">
        <OtpInput digits={digits} onChange={handleChange} />
        {error && (
          <p role="alert" className="text-center text-xs text-red-500">
            {error}
          </p>
        )}
        <p className="text-center text-xs text-gray-500">
          Didn&apos;t receive a code?{' '}
          <button
            type="button"
            onClick={() => {
              setDigits(emptyCode());
              setError(null);
              onResend();
            }}
            disabled={isSubmitting || isSending}
            className="font-medium text-gray-900 hover:underline disabled:opacity-50"
          >
            {isSending ? 'Sending...' : 'Resend'}
          </button>
        </p>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={close} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!complete || !challenge}
            isLoading={isSubmitting}
            loadingText="Verifying..."
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
