import { describe, expect, it } from 'vitest';
import type { Analysis, Sample } from '../types';
import { flightNumbers } from './flightNumbers';

const base: Analysis = {
  startTimestampMs: 0,
  endTimestampMs: 0,
  durationMs: 0,
  sampleCount: 0,
  stateTransitions: [],
  healthObservations: [],
  warnings: [],
};

// Pad at 10 m (sea-level reference), 1 s boost, coast to 110 m at 5 s, ejection at 5.5 s,
// then 6 m/s down under the chute until landing at 25 s.
function flight(): { samples: Sample[]; analysis: Analysis } {
  const samples: Sample[] = [];
  for (let t = 0; t <= 27000; t += 50) {
    const state = t < 1000 ? 'idle' : t < 2000 ? 'boost' : t < 5000 ? 'coast' : t < 25000 ? 'descent' : 'landed';
    const altitudeM =
      t < 1000
        ? 10
        : t <= 5000
          ? 10 + 100 * Math.sin((((t - 1000) / 4000) * Math.PI) / 2)
          : Math.max(10, 110 - ((6 * (t - 5000)) / 1000) * (t < 5500 ? 0.2 : 1));
    const verticalVelocityMps = t < 1000 || t >= 25000 ? 0 : t <= 5000 ? 30 : t < 7000 ? -3 : -6;
    samples.push({ timestampMs: t, state, altitudeM, verticalVelocityMps, pyroFired: t >= 5500 });
  }
  return {
    samples,
    analysis: {
      ...base,
      firstBoostTimestampMs: 1000,
      firstCoastTimestampMs: 2000,
      landingTimestampMs: 25000,
      launchAltitudeM: 10,
      maximumUpwardVelocityMps: 45.2,
      maximumAccelerationG: 12.4,
    },
  };
}

describe('flightNumbers', () => {
  it('finds the numbers of a normal flight', () => {
    const { samples, analysis } = flight();
    const numbers = flightNumbers(samples, analysis);
    expect(numbers.burnTimeS).toBe(1);
    expect(numbers.timeToApogeeS).toBe(4);
    expect(numbers.apogeeM).toBeCloseTo(100, 6);
    expect(numbers.maxSpeedMps).toBe(30);
    expect(numbers.chuteDescentMps).toBe(6);
    expect(numbers.flightTimeS).toBe(24);
  });

  it('takes the top speed from the climb, not from a spike after apogee', () => {
    const { samples, analysis } = flight();
    samples.find(sample => sample.timestampMs === 5500)!.verticalVelocityMps = 80;
    expect(flightNumbers(samples, { ...analysis, maximumUpwardVelocityMps: 80 }).maxSpeedMps).toBe(30);
  });

  it('measures the chute from the apogee when the pyro never fired', () => {
    const { samples, analysis } = flight();
    for (const sample of samples) sample.pyroFired = false;
    expect(flightNumbers(samples, analysis).chuteDescentMps).toBe(6);
  });

  it('leaves out altitude and speed when the barometer did not see the climb', () => {
    const { samples, analysis } = flight();
    const numbers = flightNumbers(samples, { ...analysis, logSummary: { BARO_CLIMB_M: '0.02' } });
    expect(numbers).toMatchObject({
      apogeeM: undefined,
      maxSpeedMps: undefined,
      timeToApogeeS: undefined,
      chuteDescentMps: undefined,
      burnTimeS: 1,
    });
  });

  it('has no apogee when the log stops in the climb', () => {
    const { samples, analysis } = flight();
    const cut = samples.filter(sample => sample.timestampMs < 1800);
    expect(
      flightNumbers(cut, { ...analysis, firstCoastTimestampMs: undefined, landingTimestampMs: undefined }),
    ).toMatchObject({
      apogeeM: undefined,
      timeToApogeeS: undefined,
      maxSpeedMps: undefined,
    });
    cut.at(-1)!.state = 'fault';
    expect(flightNumbers(cut, { ...analysis, landingTimestampMs: undefined }).apogeeM).toBeUndefined();
  });

  it('finds the apogee of a log that stops in the descent, also when the phase stayed on coast', () => {
    const { samples, analysis } = flight();
    const cut = samples.filter(sample => sample.timestampMs < 8000);
    const open = { ...analysis, landingTimestampMs: undefined };
    expect(flightNumbers(cut, open).apogeeM).toBeCloseTo(100, 6);
    const coasting = cut.map(sample => ({ ...sample, state: sample.timestampMs < 2000 ? sample.state : 'coast' }));
    expect(flightNumbers(coasting, open).apogeeM).toBeCloseTo(100, 6);
  });

  it('copes with a log that never launched', () => {
    expect(flightNumbers([{ timestampMs: 0, state: 'idle', altitudeM: 0 }], base)).toMatchObject({
      burnTimeS: undefined,
      apogeeM: undefined,
      chuteDescentMps: undefined,
    });
  });
});
