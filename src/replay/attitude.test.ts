import { describe, expect, it } from 'vitest';
import type { Sample } from '../types';
import {
  attitudeAt,
  boardXInWorld,
  climbSpin,
  hasAttitude,
  noseSign,
  reconstructAttitude,
  slerp,
  type Quaternion,
} from './attitude';

const identity: Quaternion = [1, 0, 0, 0];
// Board X turned onto world Z: 90° about world -Y.
const xUp: Quaternion = [Math.SQRT1_2, 0, -Math.SQRT1_2, 0];
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('attitude replay maths', () => {
  it('finds where board X points', () => {
    close(boardXInWorld(identity), [1, 0, 0]);
    close(boardXInWorld(xUp), [0, 0, 1]);
  });

  it('works out which end of board X is the nose from the logged tilt', () => {
    // Nose up along +X: tilt 0 and board X up.
    expect(noseSign([{ timestampMs: 0, attitudeQuaternion: xUp, tiltDeg: 0 }])).toBe(1);
    // Board mounted the other way round: board X points down while the nose is up.
    const xDown: Quaternion = [Math.SQRT1_2, 0, Math.SQRT1_2, 0];
    expect(noseSign([{ timestampMs: 0, attitudeQuaternion: xDown, tiltDeg: 10 }])).toBe(-1);
    expect(noseSign([{ timestampMs: 0 }])).toBe(1);
  });

  it('takes the short way between q and -q', () => {
    const halfway = slerp(identity, [-1, 0, 0, 0], 0.5);
    close(halfway, [1, 0, 0, 0]);
    const quarter = slerp(identity, xUp, 0.5);
    expect(Math.hypot(...quarter)).toBeCloseTo(1, 9);
    expect(boardXInWorld(quarter)[2]).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('interpolates between rows and keeps the validity of the row it is in', () => {
    const samples: Sample[] = [
      { timestampMs: 0, attitudeQuaternion: identity, attitudeValid: true },
      { timestampMs: 50, attitudeQuaternion: xUp, attitudeValid: false },
    ];
    const between = attitudeAt(samples, 25)!;
    expect(between.valid).toBe(true);
    expect(boardXInWorld(between.quaternion)[2]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(attitudeAt(samples, 80)).toEqual({ quaternion: xUp, valid: false });
    expect(attitudeAt(samples, -5)).toEqual({ quaternion: identity, valid: true });
  });

  describe('rebuilding the attitude of an older log from its gyro', () => {
    // Board X up (the nose), resting on the pad, then 1 s of boost turning at a constant rate.
    const flight = (rate: [number, number, number], seconds = 1) => {
      const rows: Sample[] = [0, 50, 100].map(t => ({
        timestampMs: t,
        state: 'idle',
        accelerationG: [1, 0, 0],
        gyroDps: [0, 0, 0],
      }));
      for (let t = 150; t <= 150 + seconds * 1000; t += 50)
        rows.push({ timestampMs: t, state: 'boost', accelerationG: [5, 0, 0], gyroDps: t === 150 ? [0, 0, 0] : rate });
      return reconstructAttitude(rows)!;
    };

    it('stands upright on the pad', () => {
      const rows = flight([0, 0, 0]);
      expect(rows[0]!.tiltDeg).toBeLessThan(0.01);
      expect(rows[0]!.attitudeReconstructed).toBe(true);
      expect(noseSign(rows)).toBe(1);
    });

    it('turns a roll about the long axis into spin, not tilt', () => {
      const last = flight([90, 0, 0]).at(-1)!;
      expect(last.tiltDeg).toBeCloseTo(0, 4);
      // The first boost row starts the turn; the rate ramps in over its first 50 ms.
      expect(last.spinDeg).toBeCloseTo(90 - 90 * 0.025, 0);
    });

    it('turns a pitch into tilt', () => {
      const last = flight([0, 45, 0]).at(-1)!;
      expect(last.tiltDeg).toBeCloseTo(45 - 45 * 0.025, 0);
      expect(last.attitudeValid).toBe(true);
    });

    it('does not turn backwards on a row whose time goes back', () => {
      const rows: Sample[] = [{ timestampMs: 0, state: 'idle', accelerationG: [1, 0, 0], gyroDps: [0, 0, 0] }];
      for (const t of [50, 100, 60, 110])
        rows.push({ timestampMs: t, state: 'boost', accelerationG: [5, 0, 0], gyroDps: [0, 90, 0] });
      const tilts = reconstructAttitude(rows)!.map(row => row.tiltDeg!);
      expect(tilts[3]).toBeCloseTo(tilts[2]!, 6);
      expect(tilts[4]).toBeGreaterThan(tilts[3]!);
    });

    it('stops trusting the attitude once the gyro clipped', () => {
      const rows = flight([3276.7, 0, 0], 0.2);
      expect(rows.at(-1)!.attitudeValid).toBe(false);
      expect(rows[0]!.attitudeValid).toBe(true);
    });

    it('is mounted the other way round when gravity points along -X', () => {
      const rows = reconstructAttitude([
        { timestampMs: 0, state: 'idle', accelerationG: [-1, 0, 0], gyroDps: [0, 0, 0] },
      ])!;
      expect(rows[0]!.tiltDeg).toBeLessThan(0.01);
      expect(noseSign(rows)).toBe(-1);
    });

    it('leaves logs alone that have their own attitude or no gyro', () => {
      expect(
        reconstructAttitude([
          { timestampMs: 0, attitudeQuaternion: identity, gyroDps: [0, 0, 0], accelerationG: [1, 0, 0] },
        ]),
      ).toBeUndefined();
      expect(reconstructAttitude([{ timestampMs: 0, accelerationG: [1, 0, 0] }])).toBeUndefined();
    });
  });

  it('has no attitude for logs from older firmware', () => {
    const old: Sample[] = [{ timestampMs: 0, rollDeg: 3 }];
    expect(hasAttitude(old)).toBe(false);
    expect(attitudeAt(old, 0)).toBeUndefined();
  });
});

describe('climbSpin', () => {
  const row = (t: number, state: string, gx: number): Sample => ({ timestampMs: t, state, gyroDps: [gx, 0, 0] });
  it('counts the turns about the long axis between launch and apogee only', () => {
    // 1 s at 360 °/s in boost and coast, then a tumble after ejection that must not count.
    const rows = [
      row(0, 'idle', 0),
      ...Array.from({ length: 21 }, (_, i) => row(100 + i * 50, i < 8 ? 'boost' : 'coast', 360)),
      row(1200, 'pyro', 3000),
    ];
    const spin = climbSpin(rows)!;
    expect(spin.turns).toBeCloseTo(1, 6);
    expect(spin.maxRateDps).toBe(360);
    expect(spin.clipped).toBe(false);
  });
  it('flags a clipped gyro and has nothing for a log without a climb', () => {
    expect(climbSpin([row(0, 'boost', -3276.7), row(50, 'coast', -3276.7)])!.clipped).toBe(true);
    expect(climbSpin([row(0, 'idle', 5)])).toBeUndefined();
  });
});
