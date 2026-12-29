import { useCallback } from 'react';
import { CancelledError, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './index';

// Shared query definitions. Keys must stay stable: src/devices/useDeviceSync.ts
// invalidates/resets them and src/main.tsx polls ['scan'] and ['device'].
export type FlightSource = 'local' | 'device';

export const queryKeys = {
  scan: ['scan'] as const,
  device: ['device'] as const,
  deviceFlights: ['device-flights'] as const,
  settings: ['settings'] as const,
  library: ['library'] as const,
  flight: (source: string | undefined, id: string | undefined) => ['flight', source, id] as const,
};

export const useScan = () => useQuery({ queryKey: queryKeys.scan, queryFn: api.scan });

/** Reads the connected flight computers now, never from the cache. Gives nothing when that fails. */
export function useRescan() {
  const client = useQueryClient();
  return useCallback(async () => {
    for (;;) {
      try {
        // Without this, fetchQuery joins a poll that started earlier and gives its older answer.
        await client.cancelQueries({ queryKey: queryKeys.scan });
        return await client.fetchQuery({ queryKey: queryKeys.scan, queryFn: api.scan, staleTime: 0, retry: false });
      } catch (error) {
        // Each drive that comes or goes starts a new scan, which cancels this one.
        if (!(error instanceof CancelledError)) return undefined;
      }
    }
  }, [client]);
}

export const useDevice = () => useQuery({ queryKey: queryKeys.device, queryFn: api.device, retry: false });

/** Device flight logs; only fetched while a flight computer is connected and readable. */
export function useDeviceFlights() {
  const device = useDevice();
  const connected = Boolean(device.data) && !device.error;
  return useQuery({ queryKey: queryKeys.deviceFlights, queryFn: api.deviceFlights, retry: false, enabled: connected });
}

export const useLibrary = () => useQuery({ queryKey: queryKeys.library, queryFn: api.library });

export const useSettingsDocument = () =>
  useQuery({ queryKey: queryKeys.settings, queryFn: api.settings, retry: false });

/** The log's file name, from lists other pages loaded; it never reads the device itself. */
export function useFlightName(source: string | undefined, id: string | undefined) {
  const device = useQuery({ queryKey: queryKeys.deviceFlights, queryFn: api.deviceFlights, enabled: false });
  const library = useQuery({ queryKey: queryKeys.library, queryFn: api.library, enabled: false });
  return source === 'device'
    ? device.data?.find(flight => flight.id === id)?.sourceFilename
    : library.data?.find(flight => flight.flightId === id)?.sourceFilename;
}

/** Whether this is a flight by YoupSpace that comes with the app. */
export function useIsExample(source: string | undefined, id: string | undefined) {
  const library = useQuery({ queryKey: queryKeys.library, queryFn: api.library, enabled: source === 'local' });
  return source === 'local' && Boolean(library.data?.find(flight => flight.flightId === id)?.example);
}

/** One flight's telemetry. Replay uses a downsampled copy; `full` loads every sample (overlay preview, matching the export). */
export const useFlight = (source: string | undefined, id: string | undefined, full = false, enabled = true) =>
  useQuery({
    queryKey: full ? [...queryKeys.flight(source, id), 'full'] : queryKeys.flight(source, id),
    queryFn: () => (source === 'device' ? api.openDevice(id!, full) : api.openLocal(id!, full)),
    enabled: Boolean(id) && enabled,
    refetchInterval: false,
  });
