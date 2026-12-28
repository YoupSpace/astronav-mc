import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './index';
import { useDeviceFlights, useFlight, useRescan, useScan } from './queries';

vi.mock('./index', () => ({
  api: { scan: vi.fn(), device: vi.fn(), deviceFlights: vi.fn(), openLocal: vi.fn(), openDevice: vi.fn() },
}));

const wrapper =
  (client: QueryClient) =>
  ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const device = {
  connectionId: '1',
  model: 'AstroNav Nano',
  mountLabel: 'E:',
  profile: {},
  debug: { checks: [] },
  health: 'healthy' as const,
};

describe('shared queries', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.deviceFlights).mockResolvedValue([]);
  });

  it('only lists device flights while a device is connected', async () => {
    vi.mocked(api.device).mockRejectedValue({ code: 'DEVICE_NOT_FOUND', message: 'No device' });
    const { result } = renderHook(() => useDeviceFlights(), { wrapper: wrapper(newClient()) });
    await waitFor(() => expect(api.device).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current.fetchStatus).toBe('idle');
    expect(api.deviceFlights).not.toHaveBeenCalled();
  });

  it('lists device flights once a device is connected', async () => {
    vi.mocked(api.device).mockResolvedValue(device);
    const client = newClient();
    renderHook(() => useDeviceFlights(), { wrapper: wrapper(client) });
    await waitFor(() => expect(api.deviceFlights).toHaveBeenCalled());
    expect(client.getQueryCache().find({ queryKey: ['device-flights'] })).toBeDefined();
  });

  it('rescans past the cache, and keeps the answer over an older poll', async () => {
    let answerPoll!: (found: (typeof device)[]) => void;
    vi.mocked(api.scan).mockResolvedValueOnce([]);
    const client = newClient();
    const { result } = renderHook(() => ({ scan: useScan(), rescan: useRescan() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.scan.data).toEqual([]));
    vi.mocked(api.scan).mockReturnValueOnce(new Promise(resolve => (answerPoll = resolve)));
    void client.invalidateQueries({ queryKey: ['scan'] });
    vi.mocked(api.scan).mockResolvedValueOnce([device]);
    await act(async () => expect(await result.current.rescan()).toEqual([device]));
    await act(async () => answerPoll([]));
    await waitFor(() => expect(result.current.scan.data).toEqual([device]));
    vi.mocked(api.scan).mockRejectedValueOnce(new Error('scan failed'));
    await act(async () => expect(await result.current.rescan()).toBeUndefined());
  });

  it('never gives a rescan that a newer poll has overtaken', async () => {
    let answerRescan!: (found: (typeof device)[]) => void;
    vi.mocked(api.scan).mockResolvedValueOnce([]);
    const client = newClient();
    const { result } = renderHook(() => ({ scan: useScan(), rescan: useRescan() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.scan.data).toEqual([]));
    vi.mocked(api.scan).mockReturnValueOnce(new Promise(resolve => (answerRescan = resolve)));
    const rescanned = result.current.rescan();
    await waitFor(() => expect(api.scan).toHaveBeenCalledTimes(2));
    vi.mocked(api.scan).mockResolvedValueOnce([device]);
    await act(() => client.invalidateQueries({ queryKey: ['scan'] }));
    await act(async () => answerRescan([]));
    expect(await rescanned).not.toEqual([]);
    expect(client.getQueryData(['scan'])).toEqual([device]);
    await waitFor(() => expect(result.current.scan.data).toEqual([device]));
  });

  it('still answers a rescan when several drive changes replace it', async () => {
    vi.mocked(api.scan).mockResolvedValueOnce([device]);
    const client = newClient();
    const { result } = renderHook(() => ({ scan: useScan(), rescan: useRescan() }), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.scan.data).toEqual([device]));
    vi.mocked(api.scan).mockReturnValue(new Promise(() => undefined));
    const rescanned = result.current.rescan();
    await waitFor(() => expect(api.scan).toHaveBeenCalledTimes(2));
    void client.invalidateQueries({ queryKey: ['scan'] });
    await waitFor(() => expect(api.scan).toHaveBeenCalledTimes(3));
    vi.mocked(api.scan).mockResolvedValue([]);
    await act(() => client.invalidateQueries({ queryKey: ['scan'] }));
    await act(async () => expect(await rescanned).toEqual([]));
  });

  it('caches flights under a stable source/id key', async () => {
    vi.mocked(api.openLocal).mockResolvedValue({ samples: [], analysis: {} as never });
    const client = newClient();
    const { result } = renderHook(() => useFlight('local', 'abc'), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.openLocal).toHaveBeenCalledWith('abc', false);
    expect(client.getQueryData(['flight', 'local', 'abc'])).toBeDefined();
  });
});
