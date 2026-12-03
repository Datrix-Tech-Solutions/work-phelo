'use client';

import { useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { Button } from '@/components/atoms/Button';
import { EmailField } from '@/components/atoms/EmailField';
import { isValidEmail } from '@/lib/utils';

interface Props {
  employeeName: string;
  defaultEmail: string;
  isSending: boolean;
  onClose: () => void;
  onSend: (email: string) => void;
}

/** Mount only while open, so the email starts from the employee's current one. */
export function SendInviteModal({ employeeName, defaultEmail, isSending, onClose, onSend }: Props) {
  const [email, setEmail] = useState(defaultEmail.toLowerCase());
  const trimmed = email.trim();

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Send Invite"
      description={`${employeeName} will get a login for the system. The invite goes to this email.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSending}>
            Cancel
          </Button>
          <Button
            onClick={() => onSend(trimmed)}
            disabled={!isValidEmail(trimmed)}
            isLoading={isSending}
            loadingText="Sending…"
          >
            Send Invite
          </Button>
        </>
      }
    >
      <div className="pt-3">
        <EmailField label="Email" value={email} onChange={setEmail} />
      </div>
    </Modal>
  );
}
