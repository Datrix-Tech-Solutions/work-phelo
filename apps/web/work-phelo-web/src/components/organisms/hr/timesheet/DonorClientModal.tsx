'use client';

import { useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { PhoneInput } from '@/components/atoms/PhoneInput';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { useCreateProjectClient } from '@/hooks/hr/useProjectClients';
import { useTimesheetData } from '@/hooks/hr/useTimesheetData';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';

const BUSINESS_TYPE_OPTIONS = [
  'Individuals',
  'Small Businesses',
  'Corporations',
  'Government Agencies',
  'NGOs',
  'Other',
].map((type) => ({ value: type, label: type }));

const EMPTY_FORM = {
  name: '',
  businessType: '',
  country: '',
  address: '',
  contactPerson: '',
  phone: '',
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** The one being edited; a new one is added without it. */
  client?: { id: string; name: string };
}

export function DonorClientModal({ isOpen, onClose, client: editing }: Props) {
  const toast = useToast();
  const createClient = useCreateProjectClient();
  const { donorDetails, saveDonorDetails, updateDonorDetails } = useTimesheetData();
  const [form, setForm] = useState(EMPTY_FORM);
  const [nameError, setNameError] = useState('');

  // The form takes the saved details each time the pop-up opens on one.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      const saved = editing ? donorDetails[editing.id] : undefined;
      setForm(
        editing
          ? {
              name: editing.name,
              businessType: saved?.businessType ?? '',
              country: saved?.country ?? '',
              address: saved?.address ?? '',
              contactPerson: saved?.contactPerson ?? '',
              phone: saved?.phone ?? '',
            }
          : EMPTY_FORM,
      );
    }
  }

  const set = (key: keyof typeof EMPTY_FORM, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const handleClose = () => {
    setForm(EMPTY_FORM);
    setNameError('');
    onClose();
  };

  /** The name goes to project management, which both share; the other details stay in this browser. */
  const handleSave = async () => {
    const { name, ...details } = form;
    if (!name.trim()) return setNameError('Enter the name');
    // A dial code on its own isn't a number.
    const phone = /^\+\d{1,3}$/.test(details.phone) ? '' : details.phone;
    if (editing) {
      updateDonorDetails(editing.id, { ...details, phone });
      toast.success('Donor or client updated');
      return handleClose();
    }
    try {
      const client = await createClient.mutateAsync(name.trim());
      saveDonorDetails(client.id, { ...details, phone });
      toast.success('Donor or client saved');
      handleClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to save the donor or client'));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={editing ? 'Edit Donor or Client' : 'Add Donor or Client'}
      description="Their business and contact details."
      width="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} isLoading={createClient.isPending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <div className="mt-4 flex flex-col gap-3 p-0.5">
        <Input
          label="Name"
          placeholder="Organisation or person's name"
          value={form.name}
          onChange={(e) => {
            setNameError('');
            set('name', e.target.value);
          }}
          error={nameError}
          // The name is project management's, which can't be changed from here.
          disabled={!!editing}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SearchSelect
            label="Business Type"
            placeholder="Select a business type"
            size="sm"
            options={BUSINESS_TYPE_OPTIONS}
            value={form.businessType}
            onChange={(businessType) => set('businessType', businessType)}
          />
          <Input
            label="Country"
            placeholder="e.g. Ghana"
            value={form.country}
            onChange={(e) => set('country', e.target.value)}
          />
        </div>
        <Input
          label="Address"
          placeholder="Street, city"
          value={form.address}
          onChange={(e) => set('address', e.target.value)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Contact Person"
            placeholder="Who to reach"
            value={form.contactPerson}
            onChange={(e) => set('contactPerson', e.target.value)}
          />
          <PhoneInput
            label="Phone Number"
            value={form.phone}
            onChange={(phone) => set('phone', phone)}
          />
        </div>
      </div>
    </Modal>
  );
}
