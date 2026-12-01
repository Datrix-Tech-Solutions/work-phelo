'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { Modal } from '@/components/organisms/shared/Modal';
import { SegmentedToggle } from '@/components/atoms/SegmentedToggle';
import { useToast } from '@/hooks/useToast';
import { useApprovalFrequency, useSetApprovalFrequency } from '@/hooks/hr/useTimeApprovals';
import type { ApprovalFrequency } from '@/types/timesheet';

const OPTIONS: { value: ApprovalFrequency; label: string }[] = [
  { value: 'Daily', label: 'Daily' },
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Monthly', label: 'Monthly' },
];

interface Props {
  onClose: () => void;
}

/** Sets how often time is submitted for approval. Mount it only while it is open. */
export function ApprovalFrequencyModal({ onClose }: Props) {
  const { frequency: saved } = useApprovalFrequency();
  const setFrequency = useSetApprovalFrequency();
  const toast = useToast();
  const [selected, setSelected] = useState<ApprovalFrequency>(saved);

  const submit = async () => {
    try {
      await setFrequency.mutateAsync(selected);
      toast.success('Approval frequency saved');
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Frequency could not be saved');
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Approval Frequency"
      description="How often time is submitted for approval."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={setFrequency.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <SegmentedToggle value={selected} onChange={setSelected} options={OPTIONS} />
    </Modal>
  );
}
