import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FlightReplayPage from './FlightReplayPage';
import { api } from '../api';
import { useReplayView } from '../replay/view';
import type { LibraryFlight } from '../types';

vi.mock('../components/TelemetryChart', () => ({
  default: ({ chart }: { chart: { title: string } }) => <div>{chart.title} enlarged</div>,
}));
vi.mock('../components/RocketReplay', () => ({ default: () => <div>Rocket replay</div> }));
vi.mock('../api', () => ({
  api: { device: vi.fn(), openLocal: vi.fn(), openDevice: vi.fn(), deviceFlights: vi.fn(), library: vi.fn() },
  message: (error: unknown) =>
    error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error),
}));

const flight = {
  samples: [
    { timestampMs: 0, state: 'BOOST', altitudeM: 12 },
    { timestampMs: 1000, state: 'COAST', altitudeM: 40 },
  ],
  analysis: {
    startTimestampMs: 0,
    endTimestampMs: 1000,
    durationMs: 1000,
    sampleCount: 2,
    stateTransitions: [
      { timestampMs: 0, state: 'BOOST' },
      { timestampMs: 1000, state: 'COAST' },
    ],
    healthObservations: [],
    warnings: [],
  },
};
const renderPage = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/replay/:source/:id" element={<FlightReplayPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const scrollIntoView = vi.fn();

describe('FlightReplayPage', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.clearAllMocks();
    useReplayView.setState({ view: 'timeline' });
    vi.mocked(api.device).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No device' });
  });

  it('renders a local flight replay', async () => {
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    renderPage('/replay/local/local-1');
    expect(await screen.findByRole('region', { name: 'Altitude' })).toBeInTheDocument();
    expect(api.openLocal).toHaveBeenCalledWith('local-1', false);
    expect(screen.getByText('Local library · 2 samples')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeInTheDocument();
    expect(screen.queryByText(/data warning/)).not.toBeInTheDocument();
    expect(screen.getByText(/does not record its flight-estimate settings/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Analysis' }));
    expect(screen.getByRole('region', { name: 'Analysis' })).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('says that an example is not a flight of the user', async () => {
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    vi.mocked(api.library).mockResolvedValue([
      {
        flightId: 'example-1',
        sourceFilename: 'YoupSpace example B4-4.csv',
        example: true,
      } as LibraryFlight,
    ]);
    renderPage('/replay/local/example-1');
    expect(await screen.findByText('Flown by YoupSpace, not your flight')).toBeInTheDocument();
  });

  it('shows the values at the cursor and jumps to a phase', async () => {
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    renderPage('/replay/local/local-1');
    const altitude = within(await screen.findByRole('region', { name: 'Altitude' }));
    expect(altitude.getByText('12', { selector: '.strip__now *' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Seek to COAST/ }));
    expect(altitude.getByText('40', { selector: '.strip__now *' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Replay timeline' })).toHaveValue('1000');
    await userEvent.click(screen.getByRole('button', { name: 'Previous state transition' }));
    expect(altitude.getByText('12', { selector: '.strip__now *' })).toBeInTheDocument();
  });

  it('switches to separate charts and keeps the estimates and the analysis', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({
      ...flight,
      analysis: {
        ...flight.analysis,
        flightSettings: { estimatedHeightM: 40, heightMarginM: 10, estimatedSpeedMps: 30, speedMarginMps: 10 },
      },
    });
    renderPage('/replay/local/local-1');
    await userEvent.click(await screen.findByRole('tab', { name: 'Separate charts' }));
    for (const title of ['Altitude', 'Velocity', 'Acceleration', 'Roll and pitch', 'Temperature', 'Pressure'])
      expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Flight estimates' })).toBeInTheDocument();
    expect(screen.getByText('Rocket replay')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enlarge Velocity' }));
    expect(screen.getByRole('dialog', { name: 'Velocity' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: 'Next flight' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'One timeline' }));
    expect(screen.queryByText('Velocity enlarged')).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Replay timeline' })).toBeInTheDocument();
  });

  it('shows above the charts that the pyro did not fire', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({
      ...flight,
      analysis: { ...flight.analysis, logSummary: { PYRO_BLOCKED_REASON: 'baro_unreliable' } },
    });
    renderPage('/replay/local/local-1');
    const bar = within(await screen.findByRole('region', { name: 'Flight computer checks in short' }));
    expect(bar.getByText('The pyro did not fire')).toBeInTheDocument();
  });

  it('enlarges one chart', async () => {
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    renderPage('/replay/local/local-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Enlarge Velocity' }));
    expect(screen.getByText('Velocity enlarged')).toBeInTheDocument();
  });

  it('hides one axis but never the last one', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({
      ...flight,
      samples: flight.samples.map(sample => ({ ...sample, accelerationG: [3, 4, 0] as [number, number, number] })),
    });
    renderPage('/replay/local/local-1');
    const strip = within(await screen.findByRole('region', { name: 'Acceleration' }));
    expect(strip.getByText('5')).toBeInTheDocument();
    await userEvent.click(strip.getByRole('checkbox', { name: 'Show Acceleration X' }));
    await userEvent.click(strip.getByRole('checkbox', { name: 'Show Acceleration Y' }));
    expect(strip.getByRole('checkbox', { name: 'Show Acceleration Z' })).toBeDisabled();
  });

  it('goes to the analysis from the data warnings', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({
      ...flight,
      analysis: { ...flight.analysis, warnings: [{ code: 'TIMING_GAP', message: 'Gap of 80 ms.', row: 4 }] },
    });
    renderPage('/replay/local/local-1');
    await userEvent.click(await screen.findByRole('button', { name: '1 data warning' }));
    expect(screen.getByRole('region', { name: 'Analysis' })).toHaveFocus();
    expect(screen.getByText('Row 4: Gap of 80 ms.')).toBeInTheDocument();
  });

  it('loads every row as well when the replay copy of a long log was thinned', async () => {
    vi.mocked(api.openLocal).mockImplementation(async (_id, full) =>
      full ? flight : { ...flight, analysis: { ...flight.analysis, sampleCount: 20000 } },
    );
    renderPage('/replay/local/long');
    expect(await screen.findByRole('region', { name: 'Altitude' })).toBeInTheDocument();
    await vi.waitFor(() => expect(api.openLocal).toHaveBeenCalledWith('long', true));
  });

  it('still opens the data warnings when the full read of a long log fails', async () => {
    const long = {
      ...flight,
      analysis: {
        ...flight.analysis,
        sampleCount: 20000,
        warnings: [{ code: 'TIMING_GAP', message: 'Gap of 80 ms.', row: 4 }],
      },
    };
    vi.mocked(api.openLocal).mockImplementation(async (_id, full) => {
      if (full) throw new Error('read failed');
      return long;
    });
    renderPage('/replay/local/long');
    expect(await screen.findByText(/could not read every row/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '1 data warning' }));
    expect(screen.getByRole('region', { name: 'Analysis' })).toHaveFocus();
    expect(screen.getByText('Row 4: Gap of 80 ms.')).toBeInTheDocument();
  });

  it('does not load the log twice when nothing was thinned', async () => {
    vi.mocked(api.openLocal).mockResolvedValue(flight);
    renderPage('/replay/local/short');
    expect(await screen.findByRole('region', { name: 'Altitude' })).toBeInTheDocument();
    expect(api.openLocal).toHaveBeenCalledTimes(1);
  });

  it('shows load errors', async () => {
    vi.mocked(api.openDevice).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'Flight log missing' });
    renderPage('/replay/device/device-1');
    expect(await screen.findByText('Flight log missing')).toBeInTheDocument();
  });
});
