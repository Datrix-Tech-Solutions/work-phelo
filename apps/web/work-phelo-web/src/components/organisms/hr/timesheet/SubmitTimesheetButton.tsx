'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { Modal } from '@/components/organisms/shared/Modal';
import { useApprovalFrequency, useSubmitTime } from '@/hooks/hr/useTimeApprovals';
import { useTimeEntries } from '@/hooks/hr/useTimeEntries';
import { useToast } from '@/hooks/useToast';
import {
  bundleTime,
  formatTimePeriod,
  submissionPeriod,
  TimePeriod,
} from '@/lib/timesheetSubmission';
import { formatWorked } from '@/lib/timesheetTime';

interface Props {
  /** Who is submitting; unavailable until known. */
  employee?: { id: string; firstName: string; lastName: string };
  /** The dates on screen. Every submission period touching them is covered. */
  shown: TimePeriod;
}

/** Your unsubmitted time in the periods touching these dates, and the way to submit it. */
function useTimeSubmission({ employee, shown }: Props) {
  const { frequency } = useApprovalFrequency();
  const submitTime = useSubmitTime();
  const toast = useToast();
  // Whole periods are submitted, which may reach past the dates on screen.
  const { entries, isLoading } = useTimeEntries(
    {
      from: submissionPeriod(frequency, shown.from).from,
      to: submissionPeriod(frequency, shown.to).to,
      employeeId: employee?.id,
    },
    !!employee,
  );
  const bundles = employee ? bundleTime(entries, frequency) : [];

  const confirm = async () => {
    if (!employee) return;
    try {
      // The server bundles it again by the same frequency, so what is listed is what is sent.
      await submitTime.mutateAsync({
        from: submissionPeriod(frequency, shown.from).from,
        to: submissionPeriod(frequency, shown.to).to,
      });
      toast.success('Timesheet submitted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Time could not be submitted');
    }
  };

  return { frequency, bundles, isLoading, submit: confirm, submitting: submitTime.isPending };
}

interface ModalProps extends Props {
  onClose: () => void;
}

/** Lists what will be submitted before doing it. Mount it only while it is open. */
export function SubmitTimesheetModal({ onClose, ...props }: ModalProps) {
  const { frequency, bundles, isLoading, submit, submitting } = useTimeSubmission(props);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Submit Timesheet"
      description={`Your time is submitted ${frequency.toLowerCase()}.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!bundles.length || submitting}
            onClick={async () => {
              await submit();
              onClose();
            }}
          >
            Submit
          </Button>
        </>
      }
    >
      {!isLoading && !bundles.length && (
        <p className="py-2 text-sm text-gray-500">No time left to submit here.</p>
      )}
      <ul className="flex flex-col divide-y divide-gray-100">
        {bundles.map((bundle) => (
          <li key={bundle.from} className="flex justify-between gap-4 py-2 text-sm">
            <span className="text-gray-600">{formatTimePeriod(bundle)}</span>
            <span className="font-medium text-gray-900">{formatWorked(bundle.minutes)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Submits your own time for approval, bundled by the frequency set on the Approvals page. */
export function SubmitTimesheetButton(props: Props) {
  const [confirming, setConfirming] = useState(false);
  const { bundles, isLoading } = useTimeSubmission(props);

  return (
    <>
      <Button
        className="gap-1.5"
        disabled={isLoading || !bundles.length}
        title={!isLoading && !bundles.length ? 'No time left to submit here' : undefined}
        onClick={() => setConfirming(true)}
      >
        <Send className="w-4 h-4" />
        Submit Timesheet
      </Button>
      {confirming && <SubmitTimesheetModal {...props} onClose={() => setConfirming(false)} />}
    </>
  );
}
