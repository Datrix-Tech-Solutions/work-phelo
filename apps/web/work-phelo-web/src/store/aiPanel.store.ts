import { create } from 'zustand';

/** The assistant pop-up, which the WorkPhelo AI page hands its chat back to. */
export const useAiPanelStore = create<{
  isOpen: boolean;
  chatId: string | null;
  /** The page the full page was opened from. */
  returnTo: string | null;
}>(() => ({ isOpen: false, chatId: null, returnTo: null }));
