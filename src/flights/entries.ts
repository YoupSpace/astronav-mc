import type { DeviceFlight, LibraryFlight } from '../types';

/** One flight, with its copy on the device, its copy in the local library, or both. */
export interface FlightEntry {
  key: string;
  name: string;
  device?: DeviceFlight;
  local?: LibraryFlight;
}

/** The logs on the device first, then the flights that are only in the library. */
export function mergeFlights(onDevice: DeviceFlight[] = [], library: LibraryFlight[] = []): FlightEntry[] {
  const copies = new Map(library.map(flight => [flight.flightId, flight]));
  const linked = onDevice.map(device => {
    const local = device.libraryFlightId ? copies.get(device.libraryFlightId) : undefined;
    if (local) copies.delete(local.flightId);
    return { key: `device-${device.id}`, name: device.sourceFilename, device, local };
  });
  const rest = [...copies.values()].map(local => ({
    key: `local-${local.flightId}`,
    name: local.sourceFilename,
    local,
  }));
  return [...linked, ...rest];
}
