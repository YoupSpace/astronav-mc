import type { Sample } from '../types';

/** Board-to-world rotation as [w, x, y, z]; world Z points up, board X is the rocket's long axis. */
export type Quaternion = [number, number, number, number];

export interface AttitudeFrame {
  quaternion: Quaternion;
  /** False once the firmware stopped trusting the gyro attitude (gyro clipped, gap, never levelled). */
  valid: boolean;
}

/** Where board X points in the world: the first column of the rotation matrix. */
export function boardXInWorld([w, x, y, z]: Quaternion): [number, number, number] {
  return [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
}

/** +1 when the nose is board +X, -1 when mounted the other way round, from the logged tilt.
 * Samples near horizontal say nothing, so each counts by how upright it is. */
export function noseSign(samples: Sample[]): 1 | -1 {
  let vote = 0;
  for (const sample of samples) {
    if (!sample.attitudeQuaternion || sample.tiltDeg == null) continue;
    vote += Math.cos((sample.tiltDeg * Math.PI) / 180) * boardXInWorld(sample.attitudeQuaternion)[2];
  }
  return vote < 0 ? -1 : 1;
}

export function slerp(a: Quaternion, b: Quaternion, t: number): Quaternion {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  // q and -q are the same rotation; take the short way round.
  const end = dot < 0 ? (b.map(v => -v) as Quaternion) : b;
  dot = Math.abs(dot);
  let wa = 1 - t,
    wb = t;
  if (dot < 0.9995) {
    const angle = Math.acos(dot),
      sin = Math.sin(angle);
    wa = Math.sin((1 - t) * angle) / sin;
    wb = Math.sin(t * angle) / sin;
  }
  const out = a.map((v, i) => wa * v + wb * end[i]!) as Quaternion;
  const norm = Math.hypot(...out);
  return out.map(v => v / norm) as Quaternion;
}

/** The attitude at a replay time, interpolated between the 20 Hz rows so playback turns smoothly. */
export function attitudeAt(samples: Sample[], timestamp: number): AttitudeFrame | undefined {
  if (!samples.length) return undefined;
  let low = 0,
    high = samples.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (samples[middle]!.timestampMs <= timestamp) low = middle;
    else high = middle - 1;
  }
  const current = samples[low]!;
  if (!current.attitudeQuaternion) return undefined;
  const valid = current.attitudeValid !== false;
  const next = samples[low + 1];
  if (!next?.attitudeQuaternion || next.timestampMs <= current.timestampMs || timestamp <= current.timestampMs)
    return { quaternion: current.attitudeQuaternion, valid };
  const t = Math.min(1, (timestamp - current.timestampMs) / (next.timestampMs - current.timestampMs));
  return { quaternion: slerp(current.attitudeQuaternion, next.attitudeQuaternion, t), valid };
}

export const hasAttitude = (samples: Sample[]) => samples.some(sample => sample.attitudeQuaternion != null);

const D2R = Math.PI / 180,
  R2D = 180 / Math.PI;
const PAD_STATES = new Set(['idle', 'armed', 'calibrating']);
// Firmware before v1.2.8 stored the gyro in 0.1 °/s steps in an int16, so it clipped at ±3276.7;
// the sensor itself stops at ±4000.
const isClipped = (value: number) => Math.abs(Math.abs(value) - 3276.7) < 0.15 || Math.abs(value) >= 3995;

/** Rotation that takes the measured gravity direction (board frame) onto world Z, as the firmware levels. */
function levelled(ax: number, ay: number, az: number): Quaternion | undefined {
  const n = Math.hypot(ax, ay, az);
  if (!(n > 0.2)) return undefined;
  const vx = ax / n,
    vy = ay / n,
    vz = az / n;
  if (vz < -0.9999) return [0, 1, 0, 0];
  const q: Quaternion = [1 + vz, vy, -vx, 0];
  const m = Math.hypot(...q);
  return q.map(v => v / m) as Quaternion;
}

/** q ⊗ the turn the body rates (°/s) make in dt seconds, as the firmware integrates its gyro. */
function integrate(q: Quaternion, gx: number, gy: number, gz: number, dt: number): Quaternion {
  const wx = gx * D2R,
    wy = gy * D2R,
    wz = gz * D2R,
    rate = Math.hypot(wx, wy, wz);
  if (rate * dt < 1e-9) return q;
  const half = (rate * dt) / 2,
    s = Math.sin(half) / rate,
    dw = Math.cos(half),
    dx = wx * s,
    dy = wy * s,
    dz = wz * s;
  const [w, x, y, z] = q;
  const out: Quaternion = [
    w * dw - x * dx - y * dy - z * dz,
    w * dx + x * dw + y * dz - z * dy,
    w * dy - x * dz + y * dw + z * dx,
    w * dz + x * dy - y * dx + z * dw,
  ];
  const n = Math.hypot(...out);
  return out.map(v => v / n) as Quaternion;
}

/** Tilt, lean direction and spin since launch, as the firmware writes them in its log. */
function attitudeAngles(q: Quaternion, launch: Quaternion, nose: 1 | -1) {
  const [nx, ny, nz] = boardXInWorld(q).map(v => v * nose) as [number, number, number];
  const tiltDeg = Math.acos(Math.max(-1, Math.min(1, nz))) * R2D;
  let tiltDirectionDeg = Math.atan2(ny, nx) * R2D;
  if (tiltDirectionDeg < 0) tiltDirectionDeg += 360;
  const [lw, lx, ly, lz] = launch,
    [w, x, y, z] = q;
  const rw = lw * w + lx * x + ly * y + lz * z,
    rx = lw * x - lx * w - ly * z + lz * y;
  const spinDeg = ((nose * 2 * Math.atan2(rx, rw) * R2D + 540) % 360) - 180;
  return { tiltDeg, tiltDirectionDeg, spinDeg };
}

/** Rebuilds the attitude of logs from before firmware v1.2.9 from their 20 Hz gyro, so fast
 * turns are lost. Undefined when the log has its own attitude or no gyro. */
export function reconstructAttitude(samples: Sample[]): Sample[] | undefined {
  if (hasAttitude(samples)) return undefined;
  const first = samples.findIndex(sample => sample.gyroDps && sample.accelerationG);
  if (first < 0) return undefined;
  const [ax0, ay0, az0] = samples[first]!.accelerationG!;
  let q = levelled(ax0, ay0, az0);
  if (!q) return undefined;
  let nose: 1 | -1 = ax0 >= 0 ? 1 : -1;
  let launch: Quaternion | undefined;
  let valid = true;
  let previous: Sample | undefined;
  return samples.map(sample => {
    const gyro = sample.gyroDps,
      accel = sample.accelerationG;
    if (!gyro || !accel || !q) return sample;
    const dt = previous?.gyroDps ? (sample.timestampMs - previous.timestampMs) / 1000 : 0;
    // A row whose time goes back (the parser warns about those) must not turn the attitude backwards.
    if (dt > 0) {
      const steps = Math.max(1, Math.min(2000, Math.round(dt / 0.005)));
      for (let step = 1; step <= steps; step++) {
        const f = (step - 0.5) / steps;
        const before = previous!.gyroDps!;
        const rate = (axis: number) => before[axis]! + (gyro[axis]! - before[axis]!) * f;
        q = integrate(q, rate(0), rate(1), rate(2), dt / steps);
      }
    }
    previous = sample;
    const state = sample.state?.toLowerCase() ?? '';
    const onPad = !launch && PAD_STATES.has(state);
    // Still on the pad: trust gravity, as the firmware's accelerometer correction does.
    if (onPad && Math.hypot(...gyro) < 3 && Math.abs(Math.hypot(...accel) - 1) < 0.05) {
      q = levelled(...accel) ?? q;
      nose = accel[0] >= 0 ? 1 : -1;
    }
    if (!launch && !onPad && state) launch = q;
    if (launch && gyro.some(isClipped)) valid = false;
    return {
      ...sample,
      attitudeQuaternion: q,
      attitudeValid: onPad || valid,
      attitudeReconstructed: true,
      ...attitudeAngles(q, launch ?? q, nose),
    };
  });
}

export interface ClimbSpin {
  /** Turns about the long axis (board X) from launch to apogee; the sign says which way. */
  turns: number;
  /** Highest spin rate about the long axis in that time, in °/s. */
  maxRateDps: number;
  /** The logged gyro clipped during the climb, so both numbers are too low. */
  clipped: boolean;
}

/** Spin about the long axis during the climb (boost and coast), integrated from the logged gyro X. */
export function climbSpin(samples: Sample[]): ClimbSpin | undefined {
  let degrees = 0,
    maxRateDps = 0,
    clipped = false,
    previous: Sample | undefined,
    climbing = false;
  for (const sample of samples) {
    const state = sample.state?.toLowerCase();
    const inClimb = state === 'boost' || state === 'coast';
    const rate = sample.gyroDps?.[0];
    if (inClimb && rate != null) {
      climbing = true;
      const before = previous?.gyroDps?.[0];
      // Trapezoid over the gap to the previous climb row.
      if (before != null) degrees += (((before + rate) / 2) * (sample.timestampMs - previous!.timestampMs)) / 1000;
      maxRateDps = Math.max(maxRateDps, Math.abs(rate));
      if (isClipped(rate)) clipped = true;
      previous = sample;
    } else if (climbing) break;
  }
  return climbing ? { turns: degrees / 360, maxRateDps, clipped } : undefined;
}
