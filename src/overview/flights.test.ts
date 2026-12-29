import { describe, expect, it } from 'vitest';
import type { FlightEntry } from '../flights/entries';
import type { LibraryFlight } from '../types';
import { estimatedFlights, flownFlights, highest } from './flights';

const entry = (name: string, serial: string, importedAt: string, apogeeM: number | null, estimate?: number) =>
  ({
    key: `${serial}-${name}`,
    name,
    local: {
      flightId: `${serial}-${name}`,
      deviceSerial: serial,
      importedAt,
      summary: {
        apogeeM,
        flightSettings: estimate == null ? null : { estimatedHeightM: estimate, heightMarginM: 20 },
      },
    } as LibraryFlight,
  }) as FlightEntry;

describe('flown flights', () => {
  it('puts the connected flight computer last, by flight number and not by import', () => {
    const flights = flownFlights(
      [
        entry('Flight_00000010.csv', 'A', '2026-01-01', 50),
        entry('Flight_00000009.csv', 'A', '2026-01-05', 60),
        entry('Recovered flight.csv', 'B', '2026-02-01', 70),
        entry('Flight_00000008.csv', 'A', '2026-01-05', null),
      ],
      'A',
    );
    expect(flights.map(({ label }) => label)).toEqual(['Recovered flight', 'Flight 9', 'Flight 10']);
    expect(highest(flights)?.label).toBe('Recovered flight');
  });

  it('leaves out the example flights, also when they are the highest', () => {
    const example = entry('YoupSpace example C6-5.csv', '', '2026-01-01', 192, 285);
    example.local!.example = true;
    const flights = flownFlights([entry('Flight_00000001.csv', 'A', '2026-01-02', 50), example]);
    expect(flights.map(({ label }) => label)).toEqual(['Flight 1']);
    expect(flownFlights([example])).toEqual([]);
  });

  it('compares only flights with an estimate that really flew', () => {
    const flights = flownFlights([
      entry('Flight_00000001.csv', 'A', '1', 90, 100),
      entry('Flight_00000002.csv', 'A', '2', 3, 100),
      entry('Flight_00000003.csv', 'A', '3', 150, 0),
      entry('Flight_00000004.csv', 'A', '4', 150),
      entry('Flight_00000005.csv', 'A', '5', 125, 100),
    ]);
    expect(estimatedFlights(flights).map(({ difference, inside }) => [Math.round(difference), inside])).toEqual([
      [-10, true],
      [25, false],
    ]);
  });
});
