import { LOW_FLIGHT_M } from '../estimator/flightModel';
import type { FlightEntry } from '../flights/entries';
import type { FlightSettings } from '../types';

export interface FlownFlight {
  key: string;
  label: string;
  /** Only the number, for a narrow column. */
  short: string;
  source: 'device' | 'local';
  id: string;
  apogeeM: number;
  flightTimeMs?: number | null;
  settings?: FlightSettings | null;
}

export interface Estimated {
  flight: FlownFlight;
  /** Percentage of the estimate that the flight came out above it. */
  difference: number;
  /** The margin as a percentage of the estimate. */
  margin: number;
  inside: boolean;
}

const logNumber = (name: string) => /^Flight_0*(\d+)\.csv$/i.exec(name)?.[1];

/**
 * The flights with a known altitude, oldest first. The logs hold no date, so the flights of the connected
 * flight computer go last, in the order of their number, and the others in the order of their import.
 * The example flights are left out: they say nothing about the rockets of the user.
 */
export function flownFlights(entries: FlightEntry[], serial?: string | null): FlownFlight[] {
  const order = ({ name, device, local }: FlightEntry) => ({
    connected: Boolean(device) || (serial != null && local?.deviceSerial === serial),
    number: Number(logNumber(name) ?? 0),
    imported: local?.importedAt ?? '',
  });
  return entries
    .filter(({ local }) => !local?.example)
    .sort((left, right) => {
      const a = order(left);
      const b = order(right);
      if (a.connected !== b.connected) return a.connected ? 1 : -1;
      return a.connected ? a.number - b.number : a.imported.localeCompare(b.imported);
    })
    .flatMap(({ key, name, device, local }) => {
      const summary = local?.summary ?? device?.analysis?.summary;
      if (summary?.apogeeM == null) return [];
      const number = logNumber(name);
      return {
        key,
        label: number ? `Flight ${number}` : name.replace(/\.csv$/i, ''),
        short: number ?? name.replace(/\.csv$/i, ''),
        source: local ? ('local' as const) : ('device' as const),
        id: local?.flightId ?? device!.id,
        apogeeM: Math.max(0, summary.apogeeM),
        flightTimeMs: summary.flightTimeMs,
        settings: summary.flightSettings,
      };
    });
}

export const highest = (flights: FlownFlight[]) =>
  flights.reduce<FlownFlight | undefined>(
    (best, flight) => (best && best.apogeeM >= flight.apogeeM ? best : flight),
    undefined,
  );

/** A very low flight says nothing about its estimate, so those are left out. */
export function estimatedFlights(flights: FlownFlight[]): Estimated[] {
  return flights.flatMap(flight => {
    const { estimatedHeightM: estimate, heightMarginM } = flight.settings ?? {};
    if (!estimate || heightMarginM == null || flight.apogeeM < LOW_FLIGHT_M) return [];
    const off = flight.apogeeM - estimate;
    return {
      flight,
      difference: (off / estimate) * 100,
      margin: (heightMarginM / estimate) * 100,
      inside: Math.abs(off) <= heightMarginM,
    };
  });
}
