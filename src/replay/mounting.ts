import type { Sample } from '../types';

/**
 * True when the board was mounted with its X axis towards the tail. Standing still on the pad the
 * accelerometer reads +1 g along the axis that points up, so X then reads about -1 g.
 */
export function boardTailUp(samples: Sample[], launchMs?: number | null): boolean {
  const onPad = samples
    .filter(
      sample =>
        (launchMs == null || sample.timestampMs < launchMs) &&
        sample.accelerationG &&
        Math.abs(Math.hypot(...sample.accelerationG) - 1) < 0.2,
    )
    .map(sample => sample.accelerationG![0]);
  if (!onPad.length) return false;
  const sorted = onPad.sort((a, b) => a - b);
  return sorted[sorted.length >> 1]! < -0.5;
}

/**
 * The samples as if the board were turned 180° about its Z axis, so X points at the nose: the X and Y
 * accelerations and rotation rates negated. Turning two axes keeps the axes right-handed, like the 3D view.
 */
export function noseForward(samples: Sample[]): Sample[] {
  return samples.map(sample => ({
    ...sample,
    accelerationG: sample.accelerationG && [
      -sample.accelerationG[0],
      -sample.accelerationG[1],
      sample.accelerationG[2],
    ],
    gyroDps: sample.gyroDps && [-sample.gyroDps[0], -sample.gyroDps[1], sample.gyroDps[2]],
  }));
}
