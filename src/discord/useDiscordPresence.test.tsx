import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { queryKeys } from '../api/queries';
import { usePresencePreference } from './presence';
import { useDiscordPresence } from './useDiscordPresence';

vi.mock('../api', () => ({
  api: {
    discordSetPresence: vi.fn().mockResolvedValue(undefined),
    discordClearPresence: vi.fn().mockResolvedValue(undefined),
    openLocal: vi.fn(() => new Promise(() => undefined)),
    deviceFlights: vi.fn(),
    library: vi.fn(),
  },
}));

let navigate: (to: string) => void = () => undefined;
function Probe() {
  navigate = useNavigate();
  useDiscordPresence();
  return null;
}

function renderAt(path: string, client = new QueryClient()) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('useDiscordPresence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    act(() => usePresencePreference.setState({ enabled: false }));
  });

  it('clears once when disabled instead of on every navigation', () => {
    act(() => usePresencePreference.setState({ enabled: false }));
    renderAt('/');
    act(() => navigate('/flights'));
    act(() => navigate('/settings'));
    expect(api.discordClearPresence).toHaveBeenCalledTimes(1);
    expect(api.discordSetPresence).not.toHaveBeenCalled();
  });

  it('shows the flight name once the library list arrives in the cache', () => {
    act(() => usePresencePreference.setState({ enabled: true }));
    const client = renderAt('/replay/local/f1');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(api.discordSetPresence).toHaveBeenLastCalledWith(expect.objectContaining({ details: 'Replaying a flight' }));
    act(() => {
      client.setQueryData(queryKeys.library, [{ flightId: 'f1', sourceFilename: 'Flight_42.csv' }]);
    });
    // Query batches cache notifications on a zero-delay timer; then the debounce runs.
    act(() => {
      vi.advanceTimersByTime(0);
    });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(api.discordSetPresence).toHaveBeenLastCalledWith(
      expect.objectContaining({ details: 'Replaying Flight_42' }),
    );
    expect(api.library).not.toHaveBeenCalled();
  });
});
