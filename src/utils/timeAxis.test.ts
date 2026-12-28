import { describe, expect, it } from 'vitest';
import type { Sample } from '../types';
import { timeAxisFor } from './timeAxis';

const at = (timestampMs: number) => ({ timestampMs }) as Sample;

describe('timeAxisFor', () => {
  it('fits the axis to the first and last sample instead of starting at 0', () => {
    const axis = timeAxisFor([at(358_953), at(363_000), at(368_702)]);
    expect(axis.min).toBe(358_953);
    expect(axis.max).toBe(368_702);
  });

  it('labels time relative to the first sample, with a decimal for short flights', () => {
    const axis = timeAxisFor([at(358_953), at(368_702)]);
    expect(axis.format(358_953)).toBe('0.0s');
    expect(axis.format(361_453)).toBe('2.5s');
  });

  it('drops the decimal for long flights', () => {
    const axis = timeAxisFor([at(1_000), at(121_000)]);
    expect(axis.format(61_400)).toBe('60s');
  });

  it('leaves the range open when there are no samples', () => {
    const axis = timeAxisFor([]);
    expect(axis.min).toBeUndefined();
    expect(axis.max).toBeUndefined();
  });
});
