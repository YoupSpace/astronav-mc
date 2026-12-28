import { create } from 'zustand';
import { api, errorCode, message } from '../api';
import { reportFrontend } from '../diagnostics';
import type { UpdateInfo, UpdateProgress } from '../types';

export type UpdateStatus = 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'blocked' | 'error';

interface UpdateState {
  status: UpdateStatus;
  update?: UpdateInfo;
  progress?: UpdateProgress;
  error?: string;
  dismissed: boolean;
  check: (manual: boolean) => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  dismissed: false,
  check: async manual => {
    set({ status: 'checking', error: undefined, dismissed: false });
    try {
      const update = await api.checkForUpdate();
      if (update) set({ status: 'available', update });
      else set({ status: manual ? 'upToDate' : 'idle', update: undefined });
    } catch (error) {
      if (get().update) {
        reportFrontend('warn', 'update re-check failed', message(error));
        set({ status: 'available' });
      } else if (manual) set({ status: 'error', error: message(error) });
      else {
        reportFrontend('warn', 'automatic update check failed', message(error));
        set({ status: 'idle' });
      }
    }
  },
  install: async () => {
    set({ status: 'downloading', progress: undefined, error: undefined });
    try {
      await api.installUpdate(progress => set({ progress }));
    } catch (error) {
      const code = errorCode(error);
      if (code === 'UPDATE_BLOCKED' || code === 'UPDATE_IN_PROGRESS') {
        set({ status: 'blocked', error: message(error) });
      } else {
        reportFrontend('error', 'update install failed', message(error));
        set({ status: 'error', error: message(error) });
      }
    }
  },
  dismiss: () => set({ dismissed: true }),
}));
