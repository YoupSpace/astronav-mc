import { create } from 'zustand';
import { Channel } from '@tauri-apps/api/core';
import { api, errorCode, message } from '../api';
import type { ExportProgress, FlightData, OverlaySettings } from '../types';
import { renderOverlayFrames } from './exportFrames';
import { buildOverlayTimeline } from './timeline';

export type ExportNoticeTone = 'success' | 'neutral' | 'error';

interface OverlayExportState {
  exporting: boolean;
  cancelling: boolean;
  /** Render progress in percent, or null when an export is running but its progress is unknown (e.g. adopted after navigation). */
  percent: number | null;
  message: string;
  tone: ExportNoticeTone;
  start: (
    input: string,
    output: string,
    flight: FlightData,
    launchPoint: number,
    settings: OverlaySettings,
  ) => Promise<void>;
  cancel: () => Promise<void>;
  sync: () => Promise<void>;
  notify: (message: string, tone?: ExportNoticeTone) => void;
}

const initialState = {
  exporting: false,
  cancelling: false,
  percent: 0 as number | null,
  message: '',
  tone: 'success' as ExportNoticeTone,
};
const POLL_MS = 1000;
/** Share of the progress bar for rendering the overlay frames; FFmpeg encoding fills the rest. */
const RENDER_SHARE = 15;
let polling = false;
let ownsExport = false;
let generation = 0;

const IN_PROGRESS_MESSAGE =
  'Another overlay export is already running. Wait for it to finish or cancel it before starting a new one.';

/** Lives at module level, so leaving Overlay studio does not lose a running export or allow
 * a second one. */
export const useOverlayExportStore = create<OverlayExportState>((set, get) => {
  // Follows an export this window did not start (or lost track of) until the backend reports it finished.
  const watch = () => {
    if (polling) return;
    polling = true;
    const current = generation;
    const poll = async () => {
      if (current !== generation) return;
      let active = false;
      try {
        active = await api.overlayExportActive();
      } catch {
        active = false;
      }
      if (current !== generation) return;
      if (active && !ownsExport) {
        setTimeout(() => void poll(), POLL_MS);
        return;
      }
      polling = false;
      if (!ownsExport)
        set({
          exporting: false,
          cancelling: false,
          percent: 0,
          message: get().cancelling ? 'Export cancelled' : 'The running export has finished.',
          tone: 'neutral',
        });
    };
    setTimeout(() => void poll(), POLL_MS);
  };
  return {
    ...initialState,
    start: async (input, output, flight, launchPoint, settings) => {
      if (get().exporting) {
        set({ message: IN_PROGRESS_MESSAGE, tone: 'error' });
        return;
      }
      ownsExport = true;
      set({ exporting: true, cancelling: false, percent: 0, message: '', tone: 'success' });
      // Until FFmpeg starts encoding, a failure here must release the export the backend holds.
      let pendingFrames = false;
      try {
        const video = await api.beginOverlayExport(input, output);
        pendingFrames = true;
        // The export draws the overlay with the preview's own renderer, frame by frame.
        const timeline = buildOverlayTimeline(flight, launchPoint, settings, video.duration);
        await renderOverlayFrames(
          timeline.frames,
          video.width,
          video.height,
          settings,
          api.writeOverlayFrame,
          (done, total) => set({ percent: (done / total) * RENDER_SHARE }),
        );
        const progress = new Channel<ExportProgress>(event => {
          set({ percent: RENDER_SHARE + (event.percent * (100 - RENDER_SHARE)) / 100 });
        });
        pendingFrames = false;
        await api.finishOverlayExport(timeline.segments, progress);
        ownsExport = false;
        set({ exporting: false, cancelling: false, percent: 100, message: `Saved to ${output}`, tone: 'success' });
      } catch (error) {
        ownsExport = false;
        if (pendingFrames) await api.abortOverlayExport().catch(() => undefined);
        const code = errorCode(error);
        if (code === 'EXPORT_CANCELLED')
          set({ exporting: false, cancelling: false, percent: 0, message: 'Export cancelled', tone: 'neutral' });
        else if (code === 'EXPORT_IN_PROGRESS') {
          set({ exporting: true, cancelling: false, percent: null, message: IN_PROGRESS_MESSAGE, tone: 'error' });
          watch();
        } else set({ exporting: false, cancelling: false, percent: 0, message: message(error), tone: 'error' });
      }
    },
    cancel: async () => {
      if (!get().exporting) return;
      set({ cancelling: true });
      try {
        await api.cancelOverlayExport();
      } catch (error) {
        set({ cancelling: false, message: message(error), tone: 'error' });
      }
    },
    sync: async () => {
      if (ownsExport) return;
      try {
        if (await api.overlayExportActive()) {
          if (!get().exporting) set({ exporting: true, percent: null });
          watch();
        } else if (get().exporting) set({ exporting: false, cancelling: false, percent: 0 });
      } catch {
        /* keep current state when the backend cannot be queried */
      }
    },
    notify: (text, tone = 'error') => set({ message: text, tone }),
  };
});

/** Test helper: restores the initial store state. */
export function resetOverlayExportStore() {
  ownsExport = false;
  polling = false;
  generation += 1;
  useOverlayExportStore.setState(initialState);
}
