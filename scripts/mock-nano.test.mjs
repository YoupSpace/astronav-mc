import { describe, expect, it } from 'vitest';
import { flights, mockNano } from './mock-nano.mjs';

const files = mockNano();
const value = (text, key) => Number(new RegExp(`^# ${key}=(.*)$`, 'm').exec(text)?.[1]);

describe('mock Nano', () => {
  it('writes one log per flight, with as many cells as columns in every row', () => {
    const logs = Object.keys(files).filter(name => name.startsWith('logs/'));
    expect(logs).toHaveLength(flights.length);
    for (const name of logs) {
      const rows = files[name].split('\n').filter(line => line && !line.startsWith('#'));
      expect(new Set(rows.map(row => row.split(';').length))).toEqual(new Set([32]));
      expect(files[name]).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('has flights below, inside and above the height estimate', () => {
    const verdicts = flights.flatMap((flight, index) => {
      if (!flight.estimate) return [];
      const [estimate, margin] = flight.estimate;
      const off = value(files[`logs/Flight_0000000${index + 1}.csv`], 'BARO_CLIMB_M') - estimate;
      return off > margin ? 'above' : off < -margin ? 'below' : 'inside';
    });
    expect(new Set(verdicts)).toEqual(new Set(['below', 'inside', 'above']));
  });
});
