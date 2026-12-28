import { create } from 'zustand';

/** timeline: every chart under one time axis. charts: each chart in its own panel. */
export type ReplayView = 'timeline' | 'charts';

const KEY = 'astronav.replayView';

function storedView(): ReplayView {
  try {
    return localStorage.getItem(KEY) === 'charts' ? 'charts' : 'timeline';
  } catch {
    return 'timeline';
  }
}

interface ViewState {
  view: ReplayView;
  setView: (view: ReplayView) => void;
}
export const useReplayView = create<ViewState>(set => ({
  view: storedView(),
  setView: view => {
    try {
      localStorage.setItem(KEY, view);
    } catch {
      /* the choice still applies until restart */
    }
    set({ view });
  },
}));
