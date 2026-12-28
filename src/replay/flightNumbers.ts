import type { Analysis, Sample } from '../types';

export interface FlightNumbers {
  burnTimeS?: number;
  timeToApogeeS?: number;
  /** Highest point above the pad. */
  apogeeM?: number;
  maxSpeedMps?: number;
  /** Steady descent speed under the parachute, positive downwards. */
  chuteDescentMps?: number;
  flightTimeS?: number;
}

// The chute needs a moment to open and the speed to settle; the last second before landing is
// cut off because the landing detector only fires after the rocket has lain still for a while.
const CHUTE_SETTLE_MS = 2000,
  BEFORE_LANDING_MS = 1000,
  MIN_DESCENT_ROWS = 10,
  CLEAR_FALL_M = 5;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
/** The firmware logs how far the barometer climbed; below 1 m it did not see the flight, and altitude and speed are then noise (the same limit holds back the pyro). */
export function baroBlind(analysis: Analysis): boolean {
  const climb = Number(analysis.logSummary?.BARO_CLIMB_M);
  return Number.isFinite(climb) && climb < 1;
}

/** Altitude of the pad, which heights are measured from. */
export const padAltitude = (samples: Sample[], analysis: Analysis) =>
  analysis.launchAltitudeM ??
  samples.find(sample => sample.timestampMs >= (analysis.firstBoostTimestampMs ?? Infinity))?.altitudeM;

/** Whether the rocket went over the top. A log that stops in the climb has a highest row, but no apogee. `climb_ended` in the backend uses the same rule. */
const climbEnded = (flown: Sample[], peak: Sample) =>
  flown.some(
    sample =>
      /^(descent|pyro|landed)$/i.test(sample.state ?? '') ||
      (sample.timestampMs > peak.timestampMs &&
        sample.altitudeM != null &&
        peak.altitudeM! - sample.altitudeM >= CLEAR_FALL_M),
  );

const seconds = (from?: number, to?: number) => (from == null || to == null ? undefined : (to - from) / 1000);

/** The numbers that say how a flight went, from the samples and the analysis. Missing when the log cannot tell. */
export function flightNumbers(samples: Sample[], analysis: Analysis): FlightNumbers {
  const launch = analysis.firstBoostTimestampMs ?? undefined;
  const burnout = analysis.firstCoastTimestampMs ?? undefined;
  const landing = analysis.landingTimestampMs ?? undefined;
  const flown = samples.filter(
    sample => launch != null && sample.timestampMs >= launch && (landing == null || sample.timestampMs <= landing),
  );

  const blind = baroBlind(analysis);
  let peak: Sample | undefined;
  if (!blind)
    for (const sample of flown)
      if (sample.altitudeM != null && (peak?.altitudeM == null || sample.altitudeM > peak.altitudeM)) peak = sample;
  if (peak && landing == null && !climbEnded(flown, peak)) peak = undefined;
  const pad = padAltitude(samples, analysis);

  // Top speed of the climb only: after apogee an ejection charge or a blocked vent can make the
  // barometer speed jump, and that is not how fast the rocket flew.
  let maxSpeedMps: number | undefined;
  if (peak)
    for (const sample of flown)
      if (sample.timestampMs <= peak.timestampMs && sample.verticalVelocityMps != null)
        maxSpeedMps = Math.max(maxSpeedMps ?? 0, sample.verticalVelocityMps);

  const ejection = flown.find(sample => sample.pyroFired);
  const descentFrom = (ejection ?? peak)?.timestampMs;
  const descentEnd = (landing ?? samples.at(-1)?.timestampMs ?? 0) - BEFORE_LANDING_MS;
  const descending =
    descentFrom == null
      ? []
      : samples
          .filter(
            sample =>
              sample.timestampMs >= descentFrom + CHUTE_SETTLE_MS &&
              sample.timestampMs <= descentEnd &&
              sample.verticalVelocityMps != null,
          )
          .map(sample => -sample.verticalVelocityMps!);

  return {
    burnTimeS: seconds(launch, burnout),
    timeToApogeeS: seconds(launch, peak?.timestampMs),
    apogeeM: peak?.altitudeM != null && pad != null ? peak.altitudeM - pad : undefined,
    maxSpeedMps,
    chuteDescentMps: !blind && descending.length >= MIN_DESCENT_ROWS ? median(descending) : undefined,
    flightTimeS: seconds(launch, landing),
  };
}
