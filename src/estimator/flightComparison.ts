/** Compares a recorded flight with the flight-estimation settings it flew with, and suggests values for the next flight. */
import {
  FIRMWARE_MAX_HEIGHT_M,
  FIRMWARE_MAX_SPEED_MPS,
  LOW_FLIGHT_M,
  margin,
  type EstimatedSettings,
} from './flightModel';

export type Verdict = 'inside' | 'below' | 'above';
export type Comparison = { estimate: number; low: number; high: number; flown: number; verdict: Verdict };
export type FlightComparison = { height?: Comparison; speed?: Comparison; suggested?: EstimatedSettings };

/** Peak height above the launch point; the log's altitudes are relative to a ground reference taken at boot. */
export function flownHeight(maximumAltitudeM?: number | null, launchAltitudeM?: number | null) {
  return maximumAltitudeM == null ? undefined : Math.max(0, maximumAltitudeM - (launchAltitudeM ?? 0));
}

function compare(estimate: number, estimateMargin: number, flownValue: number): Comparison {
  const flown = Math.max(0, flownValue);
  const low = Math.max(0, estimate - estimateMargin);
  const high = estimate + estimateMargin;
  return { estimate, low, high, flown, verdict: flown < low ? 'below' : flown > high ? 'above' : 'inside' };
}

export function compareFlight(
  settings: EstimatedSettings,
  flown: { heightM?: number; speedMps?: number },
): FlightComparison {
  const height =
    flown.heightM === undefined ? undefined : compare(settings.estimatedHeightM, settings.heightMarginM, flown.heightM);
  const speed =
    flown.speedMps === undefined
      ? undefined
      : compare(settings.estimatedSpeedMps, settings.speedMarginMps, flown.speedMps);
  // A failed or very low flight says nothing about the next one; a 0 m/s suggestion would make the glitch filter reject real readings.
  if (!height || !speed || height.flown < LOW_FLIGHT_M) return { height, speed };
  // The same rules as the estimator: speed rounded up so the next estimate never comes in low.
  const estimatedHeightM = Math.round(height.flown);
  const estimatedSpeedMps = Math.ceil(speed.flown);
  const withinLimits = estimatedHeightM <= FIRMWARE_MAX_HEIGHT_M && estimatedSpeedMps <= FIRMWARE_MAX_SPEED_MPS;
  const suggested = withinLimits
    ? {
        estimatedHeightM,
        heightMarginM: margin(estimatedHeightM),
        estimatedSpeedMps,
        speedMarginMps: margin(estimatedSpeedMps),
      }
    : undefined;
  return { height, speed, suggested };
}
