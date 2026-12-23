'use client';

import { useRef, useState } from 'react';
import { ApprovalVerificationModal } from '@/components/organisms/inventory/ApprovalVerificationModal';
import { inventoryApi } from '@/hooks/inventory/inventoryApi';
import { useApprovalSettings } from '@/hooks/inventory/useApprovalSettings';
import { useToast } from '@/hooks/useToast';
import { extractError } from '@/lib/extractError';

/** Empty when the company has turned approval codes off. */
export interface ApprovalProof {
  challengeToken?: string;
  code?: string;
}

export interface ApprovalChallenge {
  challengeToken: string;
  maskedEmail: string;
}

export interface ApprovalRequest {
  /** The record's API path, e.g. `/transfers/{id}`. */
  path: string;
  /** What is being approved, e.g. a reference number. */
  subject: string;
  /** Replaces the approval wording when the code confirms something else. */
  wording?: { title: string; purpose: string; confirm: string };
  /** Sends the approval. Must throw on failure, so a wrong code can be retried. */
  approve: (proof: ApprovalProof) => Promise<void>;
  /** The approval failed for a reason other than the code. */
  onFailed: (err: unknown) => void;
}

/**
 * Holds an approval until the user has entered their emailed code.
 * Render `verificationModal` once, after any modal the approval was started from.
 */
export function useApprovalVerification() {
  const toast = useToast();
  const { settings, refreshSettings } = useApprovalSettings();
  const [pending, setPending] = useState<ApprovalRequest | null>(null);
  const [challenge, setChallenge] = useState<ApprovalChallenge | null>(null);
  const [isSending, setIsSending] = useState(false);
  // Lets a late reply for a cancelled approval be ignored.
  const current = useRef<ApprovalRequest | null>(null);

  const close = () => {
    current.current = null;
    setPending(null);
    setChallenge(null);
  };

  const sendCode = async (request: ApprovalRequest, isResend: boolean) => {
    setIsSending(true);
    try {
      const sent = await inventoryApi.post<ApprovalChallenge>(`${request.path}/approval-code`, {});
      if (current.current !== request) return;
      setChallenge(sent);
      if (isResend) toast.success(`A new code has been sent to ${sent.maskedEmail}`);
    } catch (err) {
      if (current.current !== request) return;
      // extractError hides the reason behind a 429, which here is worth saying.
      const limited = (err as { response?: { status?: number } }).response?.status === 429;
      toast.error(
        limited
          ? 'Too many codes requested. Please try again in 15 minutes.'
          : extractError(err, 'Could not send your code'),
      );
      if (!isResend) close();
    } finally {
      setIsSending(false);
    }
  };

  const verifyThen = (request: ApprovalRequest) => {
    // Codes are asked for until the company is known to have turned them off.
    if (settings?.requireCode === false) {
      void request.approve({}).catch((err) => {
        // They may have been turned back on since this was loaded.
        void refreshSettings();
        request.onFailed(err);
      });
      return;
    }
    current.current = request;
    setChallenge(null);
    setPending(request);
    void sendCode(request, false);
  };

  // Mounted only while pending, so each approval starts with empty boxes.
  const verificationModal = pending && (
    <ApprovalVerificationModal
      title={pending.wording?.title ?? 'Verify approval'}
      purpose={pending.wording?.purpose ?? `approve ${pending.subject}`}
      confirmLabel={pending.wording?.confirm ?? 'Verify and approve'}
      challenge={challenge}
      isSending={isSending}
      onResend={() => void sendCode(pending, true)}
      onSubmit={pending.approve}
      onFailed={pending.onFailed}
      onClose={close}
    />
  );

  return { verifyThen, isVerifying: pending !== null, verificationModal };
}
