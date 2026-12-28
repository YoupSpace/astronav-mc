import type { Analysis, Sample } from '../types';
import { sampleAt } from '../utils/samples';
import { baroBlind, padAltitude, type FlightNumbers } from './flightNumbers';

export interface Moment {
  label: string;
  timestampMs: number;
  /** Since launch. */
  timeS: number;
  /** Above the pad. */
  heightM?: number;
  speedMps?: number;
}

/** What happened when in the flight, in order. Leaves out what the log cannot tell. */
export function flightMoments(samples: Sample[], analysis: Analysis, numbers: FlightNumbers): Moment[] {
  const launch = analysis.firstBoostTimestampMs;
  if (launch == null) return [];
  const blind = baroBlind(analysis);
  const pad = padAltitude(samples, analysis);
  const apogee = numbers.timeToApogeeS == null ? undefined : launch + numbers.timeToApogeeS * 1000;
  const pyro = samples.find(sample => sample.pyroFired && sample.timestampMs >= launch)?.timestampMs;
  const found: [string, number | null | undefined][] = [
    ['Launch', launch],
    ['Burnout', analysis.firstCoastTimestampMs],
    ['Apogee', apogee],
    ['Pyro', pyro],
    ['Landing', analysis.landingTimestampMs],
  ];
  return found
    .flatMap(([label, timestampMs]) => {
      if (timestampMs == null) return [];
      const sample = blind ? undefined : sampleAt(samples, timestampMs);
      return {
        label,
        timestampMs,
        timeS: (timestampMs - launch) / 1000,
        heightM: sample?.altitudeM != null && pad != null ? sample.altitudeM - pad : undefined,
        speedMps: sample?.verticalVelocityMps ?? undefined,
      };
    })
    .sort((a, b) => a.timestampMs - b.timestampMs);
}
