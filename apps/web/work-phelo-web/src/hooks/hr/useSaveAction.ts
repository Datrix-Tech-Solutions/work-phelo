import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { apiErrorMessage } from '@/lib/apiError';

/** Runs a save, saying how it went. Answers whether it worked, so a form can stay open if not. */
export function useSaveAction() {
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const save = async (action: () => Promise<unknown>, failure: string, success?: string) => {
    setSaving(true);
    try {
      await action();
      if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error(apiErrorMessage(error, failure));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { save, saving };
}
