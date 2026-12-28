import type { Comparison } from './flightComparison';

export const verdictText = { inside: 'Inside margin', below: 'Below margin', above: 'Above margin' } as const;

/** The margin as a band, the estimate as a tick and the flown value as a dot, on one scale from 0. */
export default function RangeBar({ comparison }: { comparison: Comparison }) {
  const { estimate, low, high, flown, verdict } = comparison;
  const scale = Math.max(high, flown) * 1.12 || 1;
  const at = (value: number) => `${(value / scale) * 100}%`;
  return (
    <span className={`flight-estimates__bar flight-estimates__bar--${verdict}`} aria-hidden="true">
      <span className="flight-estimates__band" style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})` }} />
      <span className="flight-estimates__tick" style={{ left: at(estimate) }} />
      <span className="flight-estimates__dot" style={{ left: at(flown) }} />
    </span>
  );
}
