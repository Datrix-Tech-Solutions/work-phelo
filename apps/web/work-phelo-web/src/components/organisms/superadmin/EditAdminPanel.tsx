'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { FormField } from '@/components/molecules/shared/FormField';
import { useUpdateTenantAdmin } from '@/hooks/useTenants';
import { useToast } from '@/hooks/useToast';

interface EditAdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  admin?: { name: string; email: string };
  onSuccess?: () => void;
}

interface FormValues {
  firstName: string;
  lastName: string;
  email: string;
}

export function EditAdminPanel({
  isOpen,
  onClose,
  tenantId,
  admin,
  onSuccess,
}: EditAdminPanelProps) {
  const toast = useToast();
  const { mutate: updateAdmin, isPending } = useUpdateTenantAdmin(tenantId);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>();

  useEffect(() => {
    if (isOpen && admin) {
      const [firstName = '', ...rest] = admin.name.split(' ');
      reset({ firstName, lastName: rest.join(' '), email: admin.email });
    } else if (isOpen) {
      reset({ firstName: '', lastName: '', email: '' });
    }
  }, [isOpen, admin, reset]);

  const onSubmit = (data: FormValues) => {
    updateAdmin(data, {
      onSuccess: () => {
        toast.success('Administrator updated successfully');
        onSuccess?.();
        onClose();
      },
      onError: () => toast.error('Failed to update administrator'),
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={admin ? 'Update Administrator' : 'Assign Administrator'}
      description="Set the administrator for this company."
      width="max-w-lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={isPending} loadingText="Saving..." onClick={handleSubmit(onSubmit)}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1 pt-4">
        <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
          <FormField
            label="First Name"
            registration={register('firstName', { required: 'First name is required' })}
            error={errors.firstName}
            placeholder="eg; Daniel"
          />
          <FormField
            label="Last Name"
            registration={register('lastName', { required: 'Last name is required' })}
            error={errors.lastName}
            placeholder="eg; Asante"
          />
        </div>
        <FormField
          label="Email Address"
          type="email"
          registration={register('email', {
            required: 'Email is required',
            pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Invalid email' },
          })}
          error={errors.email}
          placeholder="eg; name@companydomain.com"
        />
      </div>
    </Modal>
  );
}
