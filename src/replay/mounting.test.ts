import { describe, expect, it } from 'vitest';
import type { Sample } from '../types';
import { boardTailUp, noseForward } from './mounting';

const row = (timestampMs: number, ax: number, gx = 0): Sample => ({
  timestampMs,
  accelerationG: [ax, -0.15, 0.07],
  gyroDps: [gx, 1, 2],
});

describe('board mounting', () => {
  it('sees a board mounted tail-up from the pad', () => {
    expect(boardTailUp([row(0, -0.98), row(50, -0.99), row(100, -5), row(150, -5)], 100)).toBe(true);
    expect(boardTailUp([row(0, 0.98), row(50, 0.99), row(100, 5)], 100)).toBe(false);
  });

  it('ignores rows where the rocket was moving or flying', () => {
    expect(boardTailUp([row(0, 0.98), row(50, -3), row(100, -3), row(150, -3)])).toBe(false);
    expect(boardTailUp([{ timestampMs: 0 }])).toBe(false);
  });

  it('turns the X and Y readings around', () => {
    expect(noseForward([row(0, -5, 30)])[0]).toMatchObject({ accelerationG: [5, 0.15, 0.07], gyroDps: [-30, -1, 2] });
  });
});
