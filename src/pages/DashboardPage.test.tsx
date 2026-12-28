import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from './DashboardPage';
import { api } from '../api';

vi.mock('../api', () => ({
  api: {
    scan: vi.fn(),
    device: vi.fn(),
    deviceFlights: vi.fn(),
    select: vi.fn(),
    settings: vi.fn(),
    openDevice: vi.fn(),
    openLocal: vi.fn(),
    library: vi.fn(),
  },
  message: (error: unknown) => String(error),
  errorCode: (error: unknown) =>
    error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined,
}));

const renderPage = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const device = {
  connectionId: '1',
  model: 'AstroNav Nano',
  mountLabel: 'E:',
  profile: { serialNumber: 'NANO-1', logCount: 2, lastFlightAltitudeM: null, lastFlightSpeedMps: null },
  debug: {
    vinVoltage: 5.02,
    checks: [
      { name: 'BARO_OK', value: true },
      { name: 'IMU_CONFIG_OK', value: true },
      { name: 'IMU_STREAM_OK', value: false },
      { name: 'FLASH_FS_OK', value: null },
    ],
  },
  health: 'healthy' as const,
};

const settings = {
  settings: {
    estimatedHeightM: 500,
    heightMarginM: 100,
    estimatedSpeedMps: 90,
    speedMarginMps: 20,
    launchThresholdG: 2,
    firePyroApogee: true,
    minPyroFireHeightM: 20,
  },
  profile: {},
  debug: { checks: [] },
  revision: 'a',
};
const analysis = {
  startTimestampMs: 0,
  endTimestampMs: 9000,
  durationMs: 9000,
  sampleCount: 3,
  stateTransitions: [],
  healthObservations: [],
  warnings: [],
  firstBoostTimestampMs: 0,
  launchAltitudeM: 0,
  flightSettings: { estimatedHeightM: 320, heightMarginM: 96, estimatedSpeedMps: 60, speedMarginMps: 10 },
};
const samples = [
  { timestampMs: 0, altitudeM: 0, verticalVelocityMps: 0 },
  { timestampMs: 3000, altitudeM: 200, verticalVelocityMps: 95 },
  { timestampMs: 6000, altitudeM: 285, verticalVelocityMps: 0 },
];
const row = { id: 'f1', sourceFilename: 'Flight_00000001.csv', analysis };

describe('Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockRejectedValue(new Error('not connected'));
    vi.mocked(api.deviceFlights).mockResolvedValue([]);
    vi.mocked(api.settings).mockResolvedValue(settings);
    vi.mocked(api.library).mockResolvedValue([]);
  });

  it('shows the firmware version without the model name', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue({
      ...device,
      profile: { ...device.profile, version: 'AstroNav-Nano-Self-Test-9352178' },
    });
    renderPage();
    expect(await screen.findByText(/Self-Test-9352178/)).toHaveTextContent('NANO-1 · Firmware Self-Test-9352178');
  });

  it('shows the disconnected state', async () => {
    vi.mocked(api.scan).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    expect(screen.queryByText(/Nano/)).not.toBeInTheDocument();
  });

  it('shows connected device telemetry', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    renderPage();
    expect(await screen.findByText(/NANO-1/)).toBeInTheDocument();
    expect(screen.getAllByText('AstroNav Nano').length).toBeGreaterThan(0);
    expect(screen.getByText('5.02 V')).toBeInTheDocument();
  });

  it('waits for device details after the scan completes', async () => {
    let resolveDevice!: (value: typeof device) => void;
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockReturnValue(
      new Promise(resolve => {
        resolveDevice = resolve;
      }),
    );

    renderPage();

    expect(await screen.findByText('Loading flight computer details…')).toBeInTheDocument();
    resolveDevice(device);
    expect(await screen.findByText(/NANO-1/)).toBeInTheDocument();
    expect(screen.getByText('5.02 V')).toBeInTheDocument();
  });

  it('selects one of multiple connected devices without reloading', async () => {
    vi.mocked(api.scan).mockResolvedValue([
      device,
      { ...device, connectionId: '2', profile: { ...device.profile, serialNumber: 'NANO-2' } },
    ]);
    vi.mocked(api.device).mockRejectedValue({
      code: 'MULTIPLE_DEVICES_FOUND',
      message: 'More than one flight computer is connected',
    });
    vi.mocked(api.select).mockImplementation(async () => {
      vi.mocked(api.device).mockResolvedValue(device);
      return device;
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /NANO-1/ }));
    expect(api.select).toHaveBeenCalled();
    expect(vi.mocked(api.select).mock.calls[0]?.[0]).toBe('1');
    expect(await screen.findByText('5.02 V')).toBeInTheDocument();
  });

  it('asks which device to use when a second one is connected', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['device'], device);
    vi.mocked(api.scan).mockResolvedValue([
      device,
      { ...device, connectionId: '2', profile: { ...device.profile, serialNumber: 'NANO-2' } },
    ]);
    vi.mocked(api.device).mockRejectedValue({ code: 'MULTIPLE_DEVICES_FOUND', message: 'More than one' });
    renderPage(client);
    expect(await screen.findByRole('button', { name: /NANO-2/ })).toBeInTheDocument();
  });

  it('groups the checks of one part and shows when one failed or none were reported', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    renderPage();
    const value = async (label: string) => (await screen.findByText(label)).nextSibling;
    expect(await value('Barometer')).toHaveTextContent('OK');
    expect(await value('Motion sensor')).toHaveTextContent('Failed');
    expect(await value('Flash memory')).toHaveTextContent('Not reported');
  });

  it('shows the numbers of the last flight without its estimates', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.deviceFlights).mockResolvedValue([row]);
    vi.mocked(api.openDevice).mockResolvedValue({
      samples,
      analysis: { ...analysis, firstCoastTimestampMs: 1250, landingTimestampMs: 9000 },
    });
    renderPage();
    const value = async (label: string) => (await screen.findByText(label)).nextSibling;
    await screen.findByText('285 m');
    expect(await value('Altitude')).toHaveTextContent('285 m');
    expect(await value('Max speed')).toHaveTextContent('95 m/s');
    expect(await value('Burn time')).toHaveTextContent('1.25 s');
    expect(await value('Flight time')).toHaveTextContent('9 s');
    expect(screen.getByText('Last flight').closest('section')).not.toHaveTextContent(/margin|expected/i);
  });

  it('falls back to the device record when the newest log cannot be read', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue({ ...device, profile: { ...device.profile, lastFlightAltitudeM: 123 } });
    vi.mocked(api.deviceFlights).mockResolvedValue([{ ...row, analysis: undefined }]);
    renderPage();
    expect(await screen.findByText('123 m')).toBeInTheDocument();
    expect(screen.queryByText('Burn time')).not.toBeInTheDocument();
    expect(api.openDevice).not.toHaveBeenCalled();
  });

  it('says when there is no last flight', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    renderPage();
    expect(await screen.findByText('No flight logs on the flight computer yet.')).toBeInTheDocument();
  });

  const saved = (number: number, apogeeM: number | null, estimatedHeightM = 200) => ({
    schemaVersion: 1,
    flightId: `saved-${number}`,
    deviceType: 'astronav-nano',
    deviceSerial: 'NANO-1',
    sourceFilename: `Flight_0000000${number}.csv`,
    importedAt: `2026-01-0${number}T00:00:00Z`,
    durationMs: 9000,
    sampleCount: 3,
    warnings: [],
    contentHash: String(number),
    summary: {
      apogeeM,
      flightTimeMs: 30_000,
      flightSettings: { estimatedHeightM, heightMarginM: 40, estimatedSpeedMps: 60, speedMarginMps: 10 },
    },
  });

  it('turns through the flights without a flight that has no known altitude', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.library).mockResolvedValue([saved(1, 214), saved(2, 100), saved(3, null)]);
    vi.mocked(api.openLocal).mockResolvedValue({ samples, analysis });
    renderPage();
    const next = await screen.findByRole('button', { name: 'Next slide' });
    expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
    expect(api.openLocal).not.toHaveBeenCalled();

    await userEvent.click(next);
    expect(screen.getByRole('heading', { name: 'Highest flight' })).toBeInTheDocument();
    expect(screen.getByText('Flight 1, from the local library.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open replay' })).toHaveAttribute('href', '/replay/local/saved-1');
    expect(await screen.findByRole('img', { name: /Apogee 285 m, 6 s after launch/ })).toBeInTheDocument();

    await userEvent.click(next);
    expect(screen.getByRole('img', { name: 'Flight 1: 214 m, Flight 2: 100 m' })).toBeInTheDocument();
    expect(screen.getByText('157')).toBeInTheDocument();

    await userEvent.click(next);
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Flight 1: +7%, inside the margin. Flight 2: -50%, outside the margin' }),
    ).toBeInTheDocument();

    await userEvent.click(next);
    expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
  });

  it('moves to the following slide alone, but not while the mouse is on it', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.library).mockResolvedValue([saved(1, 214), saved(2, 100)]);
    vi.mocked(api.openLocal).mockResolvedValue({ samples, analysis });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByRole('button', { name: 'Next slide' });
      const panel = screen.getByRole('navigation', { name: 'Overview slides' }).parentElement!;
      fireEvent.mouseEnter(panel);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
      fireEvent.mouseLeave(panel);
      await act(() => vi.advanceTimersByTimeAsync(8_100));
      expect(screen.getByRole('heading', { name: 'Highest flight' })).toBeInTheDocument();
      const old = screen.getByText('Next flight').closest('.overview-slide')!;
      expect(old).toHaveAttribute('inert');
      fireEvent.animationEnd(old);
      expect(old).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits while the keyboard is on a slide, also after the mouse leaves', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.library).mockResolvedValue([saved(1, 214), saved(2, 100)]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      const next = await screen.findByRole('button', { name: 'Next slide' });
      const panel = screen.getByRole('navigation', { name: 'Overview slides' }).parentElement!;
      next.matches = () => true;
      fireEvent.focus(next);
      fireEvent.mouseEnter(panel);
      fireEvent.mouseLeave(panel);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows only the next flight when there are no flights, and says when the library failed', async () => {
    vi.mocked(api.scan).mockResolvedValue([device]);
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.library).mockRejectedValue(new Error('locked'));
    renderPage();
    expect(await screen.findByText(/local library could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next slide' })).not.toBeInTheDocument();
  });
});
