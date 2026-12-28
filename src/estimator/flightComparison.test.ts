import { describe, expect, it } from 'vitest';
import { compareFlight, flownHeight } from './flightComparison';

const settings = { estimatedHeightM: 320, heightMarginM: 96, estimatedSpeedMps: 85, speedMarginMps: 26 };

describe('compareFlight', () => {
  it('reports the range, the flown value and the verdict', () => {
    expect(compareFlight(settings, { heightM: 285 }).height).toEqual({
      estimate: 320,
      low: 224,
      high: 416,
      flown: 285,
      verdict: 'inside',
    });
    expect(compareFlight(settings, { heightM: 450 }).height?.verdict).toBe('above');
    expect(compareFlight(settings, { heightM: 200 }).height?.verdict).toBe('below');
    expect(compareFlight(settings, { speedMps: 120 }).speed?.verdict).toBe('above');
    expect(compareFlight(settings, { speedMps: 50 }).speed?.verdict).toBe('below');
  });

  it('counts the range edges as inside', () => {
    expect(compareFlight(settings, { speedMps: 111 }).speed?.verdict).toBe('inside');
    expect(compareFlight(settings, { heightM: 224 }).height?.verdict).toBe('inside');
  });

  it('treats a zero margin as a single-value range', () => {
    const result = compareFlight(
      { estimatedHeightM: 100, heightMarginM: 0, estimatedSpeedMps: 30, speedMarginMps: 0 },
      { heightM: 100, speedMps: 30 },
    );
    expect(result.height?.verdict).toBe('inside');
    expect(result.speed?.verdict).toBe('inside');
  });

  it('never lets the low end go below zero', () => {
    expect(compareFlight({ ...settings, estimatedHeightM: 50, heightMarginM: 80 }, { heightM: 10 }).height?.low).toBe(
      0,
    );
  });

  it('clamps a negative flown value at zero', () => {
    expect(compareFlight(settings, { speedMps: -3 }).speed?.flown).toBe(0);
  });

  it('suggests next-flight values with the 30% margin rule, rounding speed up', () => {
    expect(compareFlight(settings, { heightM: 285, speedMps: 92.2 }).suggested).toEqual({
      estimatedHeightM: 285,
      heightMarginM: 86,
      estimatedSpeedMps: 93,
      speedMarginMps: 28,
    });
  });

  it('leaves out what it cannot compare', () => {
    const result = compareFlight(settings, { heightM: 285 });
    expect(result.height).toBeDefined();
    expect(result.speed).toBeUndefined();
    expect(result.suggested).toBeUndefined();
  });

  it('leaves out suggestions for a flight that barely left the pad', () => {
    expect(compareFlight(settings, { heightM: 3, speedMps: 0.5 }).suggested).toBeUndefined();
    expect(compareFlight(settings, { heightM: 9.9, speedMps: 12 }).suggested).toBeUndefined();
    expect(compareFlight(settings, { heightM: 10, speedMps: 12 }).suggested).toBeDefined();
  });

  it('leaves out suggestions beyond the firmware limits', () => {
    expect(compareFlight(settings, { heightM: 200000, speedMps: 90 }).suggested).toBeUndefined();
  });
});

describe('flownHeight', () => {
  it('measures from the launch altitude, never below zero', () => {
    expect(flownHeight(300, 2)).toBe(298);
    expect(flownHeight(300, null)).toBe(300);
    expect(flownHeight(1, 3)).toBe(0);
    expect(flownHeight(undefined, 2)).toBeUndefined();
  });
});
