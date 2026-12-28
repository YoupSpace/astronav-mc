import type { Sample } from '../types';

export interface TimeAxis {
  min?: number;
  max?: number;
  /** Formats a timestamp (ms since boot) as seconds since the first sample. */
  format: (timestampMs: number) => string;
}

/**
 * Fits the chart time axis to the recorded samples. Timestamps are ms since board boot,
 * so without explicit bounds the chart would start at 0 and squeeze the flight to the right.
 */
export function timeAxisFor(samples: Sample[]): TimeAxis {
  if (!samples.length) return { format: value => `${(value / 1000).toFixed(0)}s` };
  const min = samples[0]!.timestampMs;
  const max = samples[samples.length - 1]!.timestampMs;
  const decimals = max - min <= 20_000 ? 1 : 0;
  return { min, max, format: value => `${((value - min) / 1000).toFixed(decimals)}s` };
}
