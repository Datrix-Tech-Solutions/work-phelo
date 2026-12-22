'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { Toggle } from '@/components/atoms/Toggle';
import { Modal } from '@/components/organisms/shared/Modal';
import { ReportVisibility } from '@/types/reports';

interface SaveReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSaving: boolean;
  error?: string;
  initialName?: string;
  initialDescription?: string;
  onSave: (values: { name: string; description?: string; visibility: ReportVisibility }) => void;
}

export function SaveReportModal({
  isOpen,
  onClose,
  isSaving,
  error,
  initialName = '',
  initialDescription = '',
  onSave,
}: SaveReportModalProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  // A new report starts private; the author chooses to share it.
  const [shared, setShared] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(initialName);
    setDescription(initialDescription);
    setShared(false);
    // Reset on open only, so typing isn't overwritten by a parent re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const trimmed = name.trim();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Save report"
      description="Only you can see a report you save, unless you make it available to everyone."
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            isLoading={isSaving}
            disabled={trimmed.length < 2}
            onClick={() =>
              onSave({
                name: trimmed,
                description: description.trim() || undefined,
                visibility: shared ? 'EVERYONE' : 'PRIVATE',
              })
            }
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Name"
          value={name}
          maxLength={120}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          error={error}
        />
        <Input
          type="textarea"
          label="Description (optional)"
          rows={3}
          maxLength={500}
          value={description}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value)}
        />
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-gray-900">Available to everyone</p>
            <p className="text-xs text-gray-500">
              {shared
                ? 'Anyone who can open Analytics can open it. Only you and admins can change it.'
                : 'Only you can see it.'}
            </p>
          </div>
          <Toggle enabled={shared} onChange={setShared} label="Available to everyone" />
        </div>
      </div>
    </Modal>
  );
}
