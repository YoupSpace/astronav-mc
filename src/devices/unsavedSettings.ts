import { create } from 'zustand';

/**
 * Whether the device settings form holds edits that are not saved yet, so an
 * eject (which reloads the device and resets the form) can warn first.
 */
export const useUnsavedSettings = create<{ dirty: boolean; setDirty: (dirty: boolean) => void }>(set => ({
  dirty: false,
  setDirty: dirty => set({ dirty }),
}));
