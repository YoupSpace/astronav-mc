import { describe, expect, it } from 'vitest';
import { labelsThatFit, linePath, roundRange, roundStep } from './series';

describe('labelsThatFit', () => {
  const at = (...phases: [string, number][]) => phases.map(([state, timestampMs]) => ({ state, timestampMs }));
  it('hides a name that would run into the previous one shown', () => {
    const phases = at(['idle', 0], ['boost', 30], ['coast', 60], ['descent', 400]);
    expect(labelsThatFit(phases, 1000, 1000)).toEqual([true, false, true, true]);
    expect(labelsThatFit(phases, 1000, 2000)).toEqual([true, true, true, true]);
  });
  it('always shows the first name', () => {
    expect(labelsThatFit(at(['landed', 900]), 1000, 10)).toEqual([true]);
  });
});

describe('roundRange', () => {
  it('holds every value between round limits', () => {
    expect(roundRange([0, 285])).toEqual([0, 300]);
    expect(roundRange([-14, 95])).toEqual([-50, 100]);
    expect(roundRange([0.1, 0.3])).toEqual([0.1, 0.3]);
  });
  it('gives a flat line a range, and no values no range', () => {
    expect(roundRange([5, 5])).toEqual([5, 5.5]);
    expect(roundRange([])).toBeUndefined();
  });
});

describe('roundStep', () => {
  it('uses steps of 1, 2 and 5', () => {
    expect([10, 29.7, 30, 100, 600].map(range => roundStep(range, 6))).toEqual([2, 5, 5, 20, 100]);
  });
});

describe('linePath', () => {
  const same = (value: number) => value;
  it('keeps a peak that shares its pixel with other samples', () => {
    expect(
      linePath(
        [
          [0, 1],
          [0.1, 9],
          [0.2, 0],
          [0.3, 2],
        ],
        same,
        same,
      ),
    ).toBe('M0 1.0L0 0.0L0 9.0L0 2.0');
  });
  it('leaves a gap where a value is missing', () => {
    const path = linePath(
      [
        [0, 1],
        [1, undefined],
        [2, 3],
      ],
      same,
      same,
    );
    expect(path.match(/M/g)).toHaveLength(2);
  });
});
