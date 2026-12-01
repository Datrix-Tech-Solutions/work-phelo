'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { NumberField } from '@/components/atoms/NumberField';
import { OptionRadioGroup } from '@/components/molecules/hr/timesheet/OptionRadioGroup';
import { Modal } from '@/components/organisms/shared/Modal';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { BILLING_METHODS, billingOf, fixedFeeOf } from '@/lib/programmeBilling';
import { BillingMethod, Programme } from '@/types/timesheet';

interface Props {
  programme: Programme;
  onClose: () => void;
}

/** How the programme's time is billed. Mounted only while open, so it starts from what is saved. */
export function BillingSetupModal({ programme, onClose }: Props) {
  const { setProgrammeSetup } = useTimeSheetRecords();
  const { save, saving } = useSaveAction();
  const [method, setMethod] = useState<BillingMethod>(billingOf(programme).method);
  // Starts at the budget, which is what a fixed fee is usually agreed as.
  const [fixedFee, setFixedFee] = useState(fixedFeeOf(programme));

  const handleSave = async () => {
    const saved = await save(
      () =>
        setProgrammeSetup(programme.id, {
          billing: { method, ...(method === 'FIXED_FEE' ? { fixedFee } : {}) },
        }),
      'Failed to save the billing method',
    );
    if (saved) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Billing Method"
      description="How this project's time is turned into an amount to bill."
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
          label="Billing method"
          value={method}
          onChange={setMethod}
          options={BILLING_METHODS}
        />
        {method === 'FIXED_FEE' && (
          <NumberField label="Fixed fee (GHS)" value={fixedFee} onChange={setFixedFee} />
        )}
      </div>
    </Modal>
  );
}
