import type { Settings } from '../types';
import { formatNumber } from '../utils/format';

export type PyroPlan = { text: string; warning?: boolean };

/** What the apogee pyro does with these settings, on a flight that reaches the estimated altitude. */
export function pyroPlan({
  firePyroApogee,
  apogeePyroDelayS,
  minPyroFireHeightM,
  estimatedHeightM,
}: Partial<Settings>): PyroPlan {
  if (firePyroApogee == null) return { text: 'pyro is not configured', warning: true };
  if (!firePyroApogee) return { text: 'pyro is disabled' };
  if (minPyroFireHeightM != null && estimatedHeightM != null && estimatedHeightM < minPyroFireHeightM)
    return { text: 'too low for the pyro to fire', warning: true };
  return apogeePyroDelayS
    ? { text: `pyro fires ${formatNumber(apogeePyroDelayS, 2)} s later if still high enough` }
    : { text: 'pyro fires at once' };
}

/** Altitude at the top of the drawing. A very high pyro limit must not flatten the flight. */
export function scaleTop({ estimatedHeightM, heightMarginM, firePyroApogee, minPyroFireHeightM }: Partial<Settings>) {
  const high = (estimatedHeightM ?? 0) + (heightMarginM ?? 0);
  return firePyroApogee ? Math.max(high, Math.min(minPyroFireHeightM ?? 0, high * 1.5)) : high;
}
