import type { Sample } from '../types';

/** The last sample at or before `timestamp`, or the first one when they all come later. */
export function sampleAt(samples: Sample[], timestamp: number) {
  if (!samples.length) return undefined;
  let low = 0;
  let high = samples.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (samples[middle]!.timestampMs <= timestamp) low = middle;
    else high = middle - 1;
  }
  return samples[low];
}
