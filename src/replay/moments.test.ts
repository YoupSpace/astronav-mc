import { describe, expect, it } from 'vitest';
import type { Analysis, Sample } from '../types';
import { flightNumbers } from './flightNumbers';
import { flightMoments } from './moments';

const samples: Sample[] = [
  { timestampMs: 0, altitudeM: 10, verticalVelocityMps: 0 },
  { timestampMs: 1000, altitudeM: 10, verticalVelocityMps: 1 },
  { timestampMs: 2000, altitudeM: 40, verticalVelocityMps: 50 },
  { timestampMs: 5000, altitudeM: 110, verticalVelocityMps: 0 },
  { timestampMs: 5500, altitudeM: 108, verticalVelocityMps: -4, pyroFired: true },
  { timestampMs: 6000, altitudeM: 105, verticalVelocityMps: -6, pyroFired: true },
  { timestampMs: 20000, altitudeM: 10, verticalVelocityMps: 0 },
];
const analysis: Analysis = {
  startTimestampMs: 0,
  endTimestampMs: 20000,
  durationMs: 20000,
  sampleCount: samples.length,
  stateTransitions: [],
  healthObservations: [],
  warnings: [],
  firstBoostTimestampMs: 1000,
  firstCoastTimestampMs: 2000,
  landingTimestampMs: 20000,
  launchAltitudeM: 10,
};
const moments = (rows = samples, changes: Partial<Analysis> = {}) => {
  const changed = { ...analysis, ...changes };
  return flightMoments(rows, changed, flightNumbers(rows, changed));
};

describe('flightMoments', () => {
  it('gives the time since launch, the height above the pad and the speed of each moment', () => {
    expect(moments().map(({ label, timeS, heightM, speedMps }) => [label, timeS, heightM, speedMps])).toEqual([
      ['Launch', 0, 0, 1],
      ['Burnout', 1, 30, 50],
      ['Apogee', 4, 100, 0],
      ['Pyro', 4.5, 98, -4],
      ['Landing', 19, 0, 0],
    ]);
  });

  it('leaves out a pyro that never fired', () => {
    const rows = samples.map(sample => ({ ...sample, pyroFired: false }));
    expect(moments(rows).map(moment => moment.label)).toEqual(['Launch', 'Burnout', 'Apogee', 'Landing']);
  });

  it('gives only times when the barometer did not see the climb', () => {
    const blind = moments(samples, { logSummary: { BARO_CLIMB_M: '0.02' } });
    expect(blind.map(moment => moment.label)).not.toContain('Apogee');
    expect(blind.every(moment => moment.heightM === undefined && moment.speedMps === undefined)).toBe(true);
  });

  it('has none without a launch', () => {
    expect(moments(samples, { firstBoostTimestampMs: undefined })).toEqual([]);
  });
});
