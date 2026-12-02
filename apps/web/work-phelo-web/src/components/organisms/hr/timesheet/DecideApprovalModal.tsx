'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { Modal } from '@/components/organisms/shared/Modal';
import { useDecideApproval } from '@/hooks/hr/useTimeApprovals';
import { useToast } from '@/hooks/useToast';
import { formatTimePeriod } from '@/lib/timesheetSubmission';
import { formatWorked } from '@/lib/timesheetTime';
import type { ApprovalDecision, TimeApproval } from '@/types/timesheet';

const MAX_REASON = 500;

interface Props {
  approval: TimeApproval;
  decision: ApprovalDecision;
  onClose: () => void;
}

/** Confirms approving or rejecting submitted time. A rejection says why. Mount it only while open. */
export function DecideApprovalModal({ approval, decision, onClose }: Props) {
  const rejecting = decision === 'Rejected';
  const decide = useDecideApproval();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const confirm = async () => {
    if (rejecting && !reason.trim()) return setError('Say why the time is being rejected');
    try {
      await decide.mutateAsync({ id: approval.id, decision, reason: reason.trim() });
      toast.success(rejecting ? 'Time rejected' : 'Time approved');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the decision');
    }
  };

  return (
    <Modal
      isOpen
      onClose={decide.isPending ? () => {} : onClose}
      title={rejecting ? 'Reject Time' : 'Approve Time'}
      description={
        rejecting
          ? 'The time goes back to its owner to change and submit again.'
          : 'Approved time can no longer be changed.'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={decide.isPending}>
            Cancel
          </Button>
          <Button
            variant={rejecting ? 'danger' : 'primary'}
            onClick={confirm}
            isLoading={decide.isPending}
            loadingText={rejecting ? 'Rejecting…' : 'Approving…'}
          >
            {rejecting ? 'Reject' : 'Approve'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-gray-600">
          {rejecting ? 'Reject' : 'Approve'}{' '}
          <span className="font-semibold text-gray-900">
            {formatWorked(approval.pendingMinutes)}
          </span>{' '}
          submitted by <span className="font-semibold text-gray-900">{approval.name}</span> for{' '}
          {formatTimePeriod(approval)}?
        </p>
        {rejecting && (
          <Input
            type="textarea"
            label="Reason"
            rows={3}
            maxLength={MAX_REASON}
            placeholder="Why is this time being rejected?"
            value={reason}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
              setError('');
              setReason(e.target.value);
            }}
            error={error || undefined}
          />
        )}
      </div>
    </Modal>
  );
}
