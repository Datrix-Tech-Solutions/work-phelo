'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { NumberField } from '@/components/atoms/NumberField';
import { OptionRadioGroup } from '@/components/molecules/hr/timesheet/OptionRadioGroup';
import { Modal } from '@/components/organisms/shared/Modal';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { DEFAULT_ALERT_PERCENT, TRACKING_METHODS } from '@/lib/programmeBilling';
import { Programme, TrackingMethod } from '@/types/timesheet';

interface Props {
  programme: Programme;
  onClose: () => void;
}

/** What to follow the project against, for reporting. Mounted only while open. */
export function TrackingSetupModal({ programme, onClose }: Props) {
  const { setProgrammeSetup } = useTimeSheetRecords();
  const { save, saving } = useSaveAction();
  const saved = programme.tracking;
  const [method, setMethod] = useState<TrackingMethod>(saved?.method ?? 'HOURS');
  // Start from the project's estimated hours and its budget.
  const [hours, setHours] = useState(saved?.hours ?? programme.estimatedHours);
  const [cost, setCost] = useState(saved?.cost ?? programme.budget);
  const [alertPercent, setAlertPercent] = useState(saved?.alertPercent ?? DEFAULT_ALERT_PERCENT);
  const [error, setError] = useState('');

  const handleSave = async () => {
    if ((method === 'HOURS' ? hours : cost) <= 0) {
      return setError(
        method === 'HOURS' ? 'Enter the hours to track' : 'Enter the amount to track',
      );
    }
    if (alertPercent < 1 || alertPercent > 100) {
      return setError('The warning level must be between 1 and 100');
    }
    const done = await save(
      () => setProgrammeSetup(programme.id, { tracking: { method, hours, cost, alertPercent } }),
      'Failed to save the budget tracking',
    );
    if (done) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Budget Tracking"
      description="For reporting only. It follows the project's progress and doesn't change what is billed."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} isLoading={saving} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <div className="mt-4 flex flex-col gap-4 p-0.5">
        <OptionRadioGroup
          label="Track by"
          value={method}
          onChange={(next) => {
            setError('');
            setMethod(next);
          }}
          options={TRACKING_METHODS}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {method === 'HOURS' ? (
            <NumberField
              label="Hours to track against"
              value={hours}
              onChange={(value) => {
                setError('');
                setHours(value);
              }}
            />
          ) : (
            <NumberField
              label="Amount to track against (GHS)"
              value={cost}
              onChange={(value) => {
                setError('');
                setCost(value);
              }}
            />
          )}
          <NumberField
            label="Warn when this much is used (%)"
            decimals={0}
            value={alertPercent}
            onChange={(value) => {
              setError('');
              setAlertPercent(value);
            }}
          />
        </div>
        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </Modal>
  );
}
