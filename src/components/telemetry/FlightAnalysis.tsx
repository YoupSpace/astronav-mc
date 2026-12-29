import { useMemo, type Ref } from 'react';
import FlightEstimatesPanel from '../../estimator/FlightEstimatesPanel';
import { baroBlind, padAltitude, type FlightNumbers } from '../../replay/flightNumbers';
import { problemsFirst, type Finding } from '../../replay/findings';
import { flightMoments } from '../../replay/moments';
import type { Analysis, Sample } from '../../types';
import { useUnits } from '../../units/units';
import { formatNumber } from '../../utils/format';
import { Badge } from '../Badge';
import { Bone } from '../ui/Skeleton';
import FlightProfile from './FlightProfile';

interface Props {
  ref?: Ref<HTMLElement>;
  samples: Sample[];
  analysis: Analysis;
  /** From every row of the log. Missing while those rows load, and when that failed. */
  numbers?: FlightNumbers;
  waiting: boolean;
  findings: Finding[];
  /** A flight by YoupSpace that comes with the app. */
  example?: boolean;
}

/** What the user reads once per flight, below the charts. */
export default function FlightAnalysis({ ref, samples, analysis, numbers, waiting, findings, example }: Props) {
  const units = useUnits();
  const moments = useMemo(
    () => (numbers ? flightMoments(samples, analysis, numbers) : []),
    [samples, analysis, numbers],
  );
  const blind = baroBlind(analysis);
  const value = (quantity: 'length' | 'speed', metric?: number) =>
    metric == null ? '—' : `${formatNumber(units.show(quantity, metric))} ${units.label(quantity)}`;
  return (
    <section ref={ref} className="flight-analysis" aria-label="Analysis" tabIndex={-1}>
      <section className="panel" aria-labelledby="flight-moments-title">
        <h2 id="flight-moments-title">Flight from launch to landing</h2>
        {blind && (
          <p className="flight-analysis__note">
            The barometer did not see the climb, so the heights and speeds of this flight are unknown.
          </p>
        )}
        <FlightProfile
          samples={samples}
          moments={moments}
          padAltitudeM={padAltitude(samples, analysis)}
          estimate={analysis.flightSettings}
        />
        {moments.length ? (
          <table>
            <thead>
              <tr>
                <th scope="col">Moment</th>
                <th scope="col">Time</th>
                <th scope="col">Height</th>
                <th scope="col">Speed</th>
              </tr>
            </thead>
            <tbody>
              {moments.map(moment => (
                <tr key={moment.label}>
                  <th scope="row">{moment.label}</th>
                  <td>{moment.timeS.toFixed(2)} s</td>
                  <td>{value('length', moment.heightM)}</td>
                  <td>{value('speed', moment.speedMps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : waiting ? (
          <Bone height={220} />
        ) : (
          <p className="flight-analysis__note">
            {numbers
              ? 'The flight computer did not detect a launch in this log.'
              : 'Mission Control could not read every row of this log, so the times, heights and speeds are unknown.'}
          </p>
        )}
      </section>
      {waiting ? (
        <section className="panel">
          <Bone height={220} />
        </section>
      ) : (
        <FlightEstimatesPanel
          analysis={analysis}
          flown={{ heightM: numbers?.apogeeM, speedMps: numbers?.maxSpeedMps }}
          example={example}
        />
      )}
      {findings.length > 0 && (
        <section className="panel flight-checks" aria-labelledby="flight-checks-title">
          <h2 id="flight-checks-title">Flight computer checks</h2>
          <ul>
            {problemsFirst(findings).map(finding => (
              <li key={finding.label}>
                <strong>{finding.label}</strong>
                <b className={finding.tone === 'neutral' ? undefined : `is-${finding.tone}`}>{finding.value}</b>
                <p>{finding.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {analysis.warnings.length > 0 && (
        <section className="panel replay-warnings" aria-labelledby="replay-warnings-title">
          <h2 id="replay-warnings-title">Data warnings</h2>
          <ul>
            {analysis.warnings.map((warning, index) => (
              <li key={`${warning.code}-${index}`}>
                <Badge tone="warning">{warning.code.replace(/_/g, ' ')}</Badge>
                <span>
                  {warning.row ? `Row ${warning.row}: ` : ''}
                  {warning.message}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
