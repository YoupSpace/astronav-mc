import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { confirm, save } from '@tauri-apps/plugin-dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FlightsPage from './FlightsPage';
import { api } from '../api';

vi.mock('@tauri-apps/plugin-dialog', () => ({ confirm: vi.fn(), save: vi.fn() }));
vi.mock('../api', () => ({
  api: {
    device: vi.fn(),
    deviceFlights: vi.fn(),
    library: vi.fn(),
    importFlight: vi.fn(),
    deleteLocal: vi.fn(),
    deleteDevice: vi.fn(),
    exportLocal: vi.fn(),
  },
  message: (error: unknown) =>
    error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error),
}));
const localFlight = {
  schemaVersion: 1,
  flightId: 'local-1',
  deviceType: 'Nano',
  deviceSerial: 'NANO-1',
  sourceFilename: 'Flight_001.csv',
  importedAt: '2026-08-01T10:00:00Z',
  durationMs: 9200,
  sampleCount: 50,
  maximumAltitudeM: 480,
  maximumVelocityMps: 95,
  warnings: [],
  contentHash: 'hash',
};
const device = {
  connectionId: '1',
  model: 'AstroNav Nano',
  mountLabel: 'E:',
  profile: { serialNumber: 'NANO-1' },
  debug: { checks: [] },
  health: 'healthy' as const,
};
const analysis = {
  startTimestampMs: 0,
  endTimestampMs: 1000,
  durationMs: 1000,
  sampleCount: 2,
  stateTransitions: [],
  healthObservations: [],
  warnings: [],
};
const readableDeviceFlight = {
  id: 'device-2',
  sourceFilename: 'Flight_002.csv',
  deviceSerial: 'NANO-1',
  analysis,
};
const renderPage = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FlightsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('FlightsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.device).mockResolvedValue(device);
    vi.mocked(api.library).mockResolvedValue([localFlight]);
    vi.mocked(api.deviceFlights).mockResolvedValue([
      {
        id: 'device-1',
        sourceFilename: 'Flight_bad.csv',
        deviceSerial: 'NANO-1',
        error: { code: 'INVALID_CSV', message: 'Invalid row', retryable: false },
      },
    ]);
  });
  const row = async (name: string) => (await screen.findByText(name)).closest<HTMLElement>('[role="row"]')!;
  const names = () =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map(item => item.querySelector('strong')?.textContent);

  it('lists the device logs first and then the library, and filters them', async () => {
    renderPage();
    expect(within(await row('Flight_bad.csv')).getByText(/Invalid row/)).toBeInTheDocument();
    expect(within(await row('Flight_bad.csv')).queryByRole('link')).not.toBeInTheDocument();
    expect(names()).toEqual(['Flight_bad.csv', 'Flight_001.csv']);
    await userEvent.click(screen.getByRole('tab', { name: 'Local library' }));
    expect(names()).toEqual(['Flight_001.csv']);
    await userEvent.click(screen.getByRole('tab', { name: 'On the device' }));
    expect(names()).toEqual(['Flight_bad.csv']);
  });

  it('shows an imported flight once and opens the library copy', async () => {
    vi.mocked(api.deviceFlights).mockResolvedValue([{ ...readableDeviceFlight, libraryFlightId: 'local-1' }]);
    renderPage();
    const only = within(await row('Flight_002.csv'));
    expect(names()).toEqual(['Flight_002.csv']);
    expect(only.getByText('Device and library')).toBeInTheDocument();
    expect(only.getByText('480 m')).toBeInTheDocument();
    expect(only.getByRole('link')).toHaveAttribute('href', '/replay/local/local-1');
    expect(only.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });

  it('marks an example flight as not flown by the user', async () => {
    vi.mocked(api.library).mockResolvedValue([
      localFlight,
      {
        ...localFlight,
        flightId: 'example-1',
        sourceFilename: 'YoupSpace example B4-4.csv',
        deviceSerial: undefined,
        example: true,
      },
    ]);
    vi.mocked(confirm).mockResolvedValue(true);
    renderPage();
    const example = within(await row('YoupSpace example B4-4.csv'));
    expect(example.getByText('Example')).toBeInTheDocument();
    expect(example.getByText(/Flown by YoupSpace, not your flight/)).toBeInTheDocument();
    expect(example.queryByText(/imported/)).not.toBeInTheDocument();
    expect(within(await row('Flight_001.csv')).queryByText('Example')).not.toBeInTheDocument();
    await userEvent.click(example.getByRole('button', { name: 'Delete from the local library' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('You can put it back'), expect.anything());
    expect(api.deleteLocal).toHaveBeenCalledWith('example-1');
  });

  it('shows the library when no flight computer is connected', async () => {
    vi.mocked(api.device).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No flight computer was found' });
    renderPage();
    expect(await screen.findByText('Flight_001.csv')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'On the device' }));
    expect(await screen.findByText('No flight computer connected')).toBeInTheDocument();
    expect(api.deviceFlights).not.toHaveBeenCalled();
  });

  it('keeps the library visible when the device logs cannot be read', async () => {
    vi.mocked(api.deviceFlights).mockRejectedValue({ message: 'Drive is gone' });
    renderPage();
    expect(await screen.findByText('Flight_001.csv')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Drive is gone');
  });

  it('merges a flight at once when it is imported', async () => {
    vi.mocked(api.library).mockResolvedValue([]);
    vi.mocked(api.deviceFlights).mockResolvedValue([readableDeviceFlight]);
    const copy = { ...localFlight, flightId: 'local-2', sourceFilename: 'Flight_002.csv' };
    vi.mocked(api.importFlight).mockImplementation(async () => {
      vi.mocked(api.library).mockResolvedValue([copy]);
      return copy;
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Device and library')).toBeInTheDocument();
    expect(names()).toEqual(['Flight_002.csv']);
    expect(api.deviceFlights).toHaveBeenCalledTimes(1);
  });

  it('deletes a library flight after a confirmation', async () => {
    vi.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.mocked(api.deleteLocal).mockResolvedValue(undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderPage(client);
    const remove = () => screen.findByRole('button', { name: 'Delete from the local library' });
    await userEvent.click(await remove());
    expect(api.deleteLocal).not.toHaveBeenCalled();
    await userEvent.click(await remove());
    await waitFor(() => expect(api.deleteLocal).toHaveBeenCalledWith('local-1'));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['library'] }));
  });

  it('asks which copy to delete when a flight has two', async () => {
    vi.mocked(api.deviceFlights).mockResolvedValue([{ ...readableDeviceFlight, libraryFlightId: 'local-1' }]);
    vi.mocked(api.deleteDevice).mockResolvedValue(undefined);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.deleteDevice).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete from the device' }));
    await waitFor(() => expect(api.deleteDevice).toHaveBeenCalledWith('device-2'));
    expect(api.deleteLocal).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows only the most recent operation error and clears it when another operation succeeds', async () => {
    vi.mocked(api.deviceFlights).mockResolvedValue([readableDeviceFlight]);
    vi.mocked(api.importFlight).mockRejectedValue({ message: 'Import failed' });
    vi.mocked(api.deleteDevice).mockRejectedValue({ message: 'Delete failed' });
    vi.mocked(confirm).mockResolvedValue(true);
    vi.mocked(save).mockResolvedValue(null);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Import failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete from the device' }));
    expect(await screen.findByText('Delete failed')).toBeInTheDocument();
    expect(screen.queryByText('Import failed')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(screen.queryByText('Delete failed')).not.toBeInTheDocument());
  });
});
