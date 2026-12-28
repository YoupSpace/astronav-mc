import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { convertFileSrc } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OverlayPage from './OverlayPage';
import { api } from '../api';
import { resetOverlayExportStore } from '../overlay/exportStore';
import { renderOverlayFrames } from '../overlay/exportFrames';

vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage?: unknown;
    constructor(handler?: unknown) {
      this.onmessage = handler;
    }
  },
  convertFileSrc: vi.fn((path: string) => `asset://localhost/${encodeURIComponent(path)}`),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
// jsdom has no canvas; the drawing itself is covered by the backend export test and the timeline tests.
vi.mock('../overlay/exportFrames', () => ({ renderOverlayFrames: vi.fn() }));
vi.mock('../api', () => ({
  api: {
    library: vi.fn(),
    openLocal: vi.fn(),
    openDevice: vi.fn(),
    beginOverlayExport: vi.fn(),
    writeOverlayFrame: vi.fn(),
    abortOverlayExport: vi.fn(),
    finishOverlayExport: vi.fn(),
    cancelOverlayExport: vi.fn(),
    overlayExportActive: vi.fn(),
    allowVideoFile: vi.fn(),
  },
  message: (error: unknown) =>
    error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error),
  errorCode: (error: unknown) =>
    error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined,
}));

const localFlight = {
  schemaVersion: 1,
  flightId: 'local-1',
  deviceType: 'Nano',
  deviceSerial: 'NANO-1',
  sourceFilename: 'Flight_001.csv',
  importedAt: '2026-08-01T10:00:00Z',
  durationMs: 1000,
  sampleCount: 2,
  warnings: [],
  contentHash: 'hash',
};
const flight = {
  samples: [
    { timestampMs: 0, state: 'BOOST', altitudeM: 1 },
    { timestampMs: 1000, state: 'COAST', altitudeM: 20 },
  ],
  analysis: {
    startTimestampMs: 0,
    endTimestampMs: 1000,
    durationMs: 1000,
    sampleCount: 2,
    stateTransitions: [],
    healthObservations: [],
    warnings: [],
  },
};
const renderPage = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <OverlayPage />
    </QueryClientProvider>,
  );

async function prepare() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderPage(client);
  await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Flight log' }), 'local-1');
  await userEvent.click(screen.getByRole('button', { name: 'Choose video file' }));
  await screen.findByText('launch.mp4');
  await waitFor(() => expect(screen.getByRole('button', { name: /Export MP4/ })).toBeEnabled());
  return { client, view };
}

describe('OverlayPage', () => {
  let rejectExport: (error: unknown) => void;
  beforeEach(() => {
    vi.clearAllMocks();
    resetOverlayExportStore();
    vi.mocked(api.library).mockResolvedValue([localFlight]);
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    vi.mocked(api.overlayExportActive).mockResolvedValue(false);
    vi.mocked(api.allowVideoFile).mockImplementation(async path => path);
    vi.mocked(api.cancelOverlayExport).mockResolvedValue(undefined);
    vi.mocked(api.beginOverlayExport).mockResolvedValue({ width: 1280, height: 720, duration: 2 });
    vi.mocked(api.writeOverlayFrame).mockResolvedValue(undefined);
    vi.mocked(api.abortOverlayExport).mockResolvedValue(undefined);
    vi.mocked(renderOverlayFrames).mockImplementation(async (frames, _width, _height, _settings, write) => {
      for (const frame of frames) await write(frame.index, new Uint8Array([137]));
    });
    vi.mocked(api.finishOverlayExport).mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectExport = reject;
        }),
    );
    vi.mocked(open).mockResolvedValue('D:\\videos\\launch.mp4');
    vi.mocked(save).mockResolvedValue('D:\\videos\\launch-astronav-overlay.mp4');
  });

  it('names the rocket ASTRONAV NANO, or as logged, until the user types a name', async () => {
    const u = userEvent.setup();
    vi.mocked(api.library).mockResolvedValue([
      localFlight,
      { ...localFlight, flightId: 'local-2', sourceFilename: 'Flight_002.csv' },
    ]);
    vi.mocked(api.openLocal).mockImplementation(async (id: string) =>
      id === 'local-2'
        ? { ...flight, analysis: { ...flight.analysis, logSummary: { ROCKET_NAME: 'Falcon' } } }
        : flight,
    );
    renderPage();
    const name = await screen.findByRole('textbox', { name: /Rocket name/ });
    expect(name).toHaveValue('ASTRONAV NANO');
    const log = screen.getByRole('combobox', { name: 'Flight log' });
    await u.selectOptions(log, 'local-2');
    await waitFor(() => expect(name).toHaveValue('FALCON'));
    expect(screen.getByText(/From the flight log/)).toBeInTheDocument();
    await u.selectOptions(log, 'local-1');
    await waitFor(() => expect(name).toHaveValue('ASTRONAV NANO'));
    await u.clear(name);
    await u.type(name, 'my rocket');
    expect(name).toHaveValue('MY ROCKET');
    await u.selectOptions(log, 'local-2');
    expect(name).toHaveValue('MY ROCKET');
    await u.click(screen.getByRole('button', { name: 'Use the name from the flight log' }));
    await waitFor(() => expect(name).toHaveValue('FALCON'));
  });

  it('allows the picked video before converting it to an asset URL', async () => {
    await prepare();
    expect(api.allowVideoFile).toHaveBeenCalledWith('D:\\videos\\launch.mp4');
    expect(vi.mocked(api.allowVideoFile).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(convertFileSrc).mock.invocationCallOrder[0]!,
    );
  });

  it('offers the yaw rocket only for logs that record yaw', async () => {
    await prepare();
    expect(screen.getByRole('checkbox', { name: 'Roll rocket' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Pitch rocket' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Yaw rocket' })).toBeDisabled();
  });

  it('enables the yaw rocket when the log has yaw', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({
      ...flight,
      samples: flight.samples.map(sample => ({ ...sample, yawDeg: 0 })),
    });
    await prepare();
    const yaw = screen.getByRole('checkbox', { name: 'Yaw rocket' });
    expect(yaw).toBeEnabled();
    await userEvent.click(yaw);
    expect(yaw).toBeChecked();
  });

  it('previews the copy the backend returns for codecs the WebView cannot play', async () => {
    let finishPreview: (path: string) => void = () => {};
    vi.mocked(open).mockResolvedValue('D:\\videos\\hevc.mp4');
    vi.mocked(api.allowVideoFile).mockImplementation(
      () =>
        new Promise(resolve => {
          finishPreview = resolve;
        }),
    );
    renderPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Choose video file' }));
    expect(await screen.findByText('Preparing preview…')).toBeInTheDocument();
    finishPreview('C:\\cache\\overlay-preview\\preview-1.mp4');
    expect(await screen.findByText('hevc.mp4')).toBeInTheDocument();
    expect(convertFileSrc).toHaveBeenLastCalledWith('C:\\cache\\overlay-preview\\preview-1.mp4');
    expect(screen.queryByText('Preparing preview…')).not.toBeInTheDocument();
  });

  it('shows a clear message when the video cannot be previewed', async () => {
    await prepare();
    fireEvent.error(screen.getByLabelText('Overlay video preview'));
    expect(await screen.findByText(/This video could not be loaded for preview/)).toBeInTheDocument();
  });

  it('exports the previewed full-resolution flight with the preview renderer', async () => {
    const { client } = await prepare();
    expect(client.getQueryData(['flight', 'local', 'local-1', 'full'])).toEqual(flight);
    expect(api.openLocal).toHaveBeenCalledWith('local-1', true);
    await userEvent.click(screen.getByRole('button', { name: /Export MP4/ }));
    await waitFor(() => expect(api.finishOverlayExport).toHaveBeenCalled());
    expect(api.beginOverlayExport).toHaveBeenCalledWith(
      'D:\\videos\\launch.mp4',
      'D:\\videos\\launch-astronav-overlay.mp4',
    );
    const [frames, width, height] = vi.mocked(renderOverlayFrames).mock.calls[0]!;
    expect([width, height]).toEqual([1280, 720]);
    // Frame 0 is the empty overlay; the 1 s log changes the overlay every 0.1 s, then it clears.
    expect(frames).toHaveLength(11);
    expect(frames[1]!.content).toMatchObject({ state: 'BOOST', clock: 'T+ 0:00.0' });
    expect(api.writeOverlayFrame).toHaveBeenCalledTimes(11);
    const segments = vi.mocked(api.finishOverlayExport).mock.calls[0]![0];
    expect(segments).toHaveLength(11);
    expect(segments.at(-1)).toEqual({ frame: 0, duration: 1 });
    expect(api.abortOverlayExport).not.toHaveBeenCalled();
  });

  it('releases the backend export when the overlay cannot be rendered', async () => {
    vi.mocked(renderOverlayFrames).mockRejectedValue(new Error('Could not render the overlay'));
    await prepare();
    await userEvent.click(screen.getByRole('button', { name: /Export MP4/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not render the overlay');
    expect(api.abortOverlayExport).toHaveBeenCalled();
    expect(api.finishOverlayExport).not.toHaveBeenCalled();
  });

  it('cancels a running export and reports it neutrally', async () => {
    await prepare();
    await userEvent.click(screen.getByRole('button', { name: /Export MP4/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Cancel export/ }));
    expect(api.cancelOverlayExport).toHaveBeenCalled();
    rejectExport({ code: 'EXPORT_CANCELLED', message: 'Export was cancelled' });
    const notice = await screen.findByText('Export cancelled');
    expect(notice).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel export/ })).not.toBeInTheDocument();
  });

  it('keeps the running export after navigating away and back', async () => {
    const { view, client } = await prepare();
    await userEvent.click(screen.getByRole('button', { name: /Export MP4/ }));
    await screen.findByRole('button', { name: /Cancel export/ });
    view.unmount();
    renderPage(client);
    expect(await screen.findByRole('button', { name: /Cancel export/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Rendering MP4/ })).toBeDisabled();
    rejectExport({ code: 'EXPORT_CANCELLED', message: 'Export was cancelled' });
    expect(await screen.findByText('Export cancelled')).toBeInTheDocument();
  });

  it('explains when another export is already running', async () => {
    vi.mocked(api.beginOverlayExport).mockRejectedValue({
      code: 'EXPORT_IN_PROGRESS',
      message: 'An export is already running',
    });
    vi.mocked(api.overlayExportActive).mockResolvedValueOnce(false).mockResolvedValue(true);
    await prepare();
    await userEvent.click(screen.getByRole('button', { name: /Export MP4/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Another overlay export is already running/);
    expect(screen.getByRole('button', { name: /Cancel export/ })).toBeInTheDocument();
    // The running export belongs to someone else and must not be released.
    expect(api.abortOverlayExport).not.toHaveBeenCalled();
  });
});
