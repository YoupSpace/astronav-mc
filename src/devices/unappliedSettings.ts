import { create } from 'zustand';

/** The connection whose saved settings only take effect after an eject. */
export const useUnappliedSettings = create<{
  connectionId?: string;
  setConnection: (connectionId: string | undefined) => void;
}>(set => ({
  setConnection: connectionId => set({ connectionId }),
}));
