import type { Moment } from '../../replay/moments';
import { linePath } from '../../replay/series';
import type { FlightSettings, Sample } from '../../types';
import { useUnits } from '../../units/units';
import { formatNumber } from '../../utils/format';

/** Drawing units across, fine enough that every pixel keeps its highest point. */
const WIDTH = 1000;
const AROUND_FLIGHT_MS = 1000;
/** Moments closer together than this percentage of the drawing, in both directions, get one label. */
const SAME_PLACE = 3;

interface Props {
  samples: Sample[];
  moments: Moment[];
  padAltitudeM?: number;
  estimate?: FlightSettings | null;
}

/** Height over time from launch to landing, with the expected height as a band and the moments as dots. */
export default function FlightProfile({ samples, moments, padAltitudeM, estimate }: Props) {
  const units = useUnits();
  const dots = moments.filter(moment => moment.heightM != null);
  if (!dots.length || padAltitudeM == null) return null;
  const start = dots[0]!.timestampMs - AROUND_FLIGHT_MS;
  const landing = moments.find(dot => dot.label === 'Landing');
  const end = landing ? landing.timestampMs + AROUND_FLIGHT_MS : samples.at(-1)!.timestampMs;
  const flown = samples.filter(
    sample => sample.altitudeM != null && sample.timestampMs >= start && sample.timestampMs <= end,
  );
  const low = estimate ? Math.max(0, estimate.estimatedHeightM - estimate.heightMarginM) : 0;
  const high = estimate ? estimate.estimatedHeightM + estimate.heightMarginM : 0;
  const highest = flown.reduce((best, sample) => Math.max(best, sample.altitudeM! - padAltitudeM), 1);
  const top = Math.max(high, highest) * 1.18;
  const x = (timestampMs: number) => ((timestampMs - start) / (end - start)) * 100;
  const y = (heightM: number) => 100 - (Math.max(0, heightM) / top) * 100;
  const shown = (heightM: number) => formatNumber(units.show('length', heightM), 0);

  const labels: { text: string; x: number; y: number; place: string }[] = [];
  for (const dot of dots) {
    const left = x(dot.timestampMs);
    const height = y(dot.heightM!);
    const before = labels.at(-1);
    if (before && left - before.x < SAME_PLACE && Math.abs(height - before.y) < SAME_PLACE)
      before.text += `, ${dot.label.toLowerCase()}`;
    else
      labels.push({
        text: dot.label,
        x: left,
        y: height,
        place: dot.label === 'Apogee' ? 'above' : dot.label === 'Launch' || dot.label === 'Landing' ? 'below' : 'right',
      });
  }
  return (
    <div
      className="flight-profile"
      role="img"
      aria-label={`Height from launch to landing${estimate ? `, expected ${shown(low)} to ${shown(high)} ${units.label('length')}` : ''}`}
    >
      {estimate && (
        <div className="flight-profile__band" style={{ top: `${y(high)}%`, bottom: `${100 - y(low)}%` }}>
          <span>
            Expected {shown(low)} to {shown(high)} {units.label('length')}
          </span>
        </div>
      )}
      <svg viewBox={`0 0 ${WIDTH} 100`} preserveAspectRatio="none" aria-hidden="true">
        <path
          d={linePath(
            flown.map(sample => [sample.timestampMs, sample.altitudeM! - padAltitudeM] as const),
            timestampMs => (x(timestampMs) * WIDTH) / 100,
            y,
          )}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {dots.map(dot => (
        <i key={dot.label} style={{ left: `${x(dot.timestampMs)}%`, top: `${y(dot.heightM!)}%` }} />
      ))}
      {labels.map(label => (
        <span key={label.text} className={`is-${label.place}`} style={{ left: `${label.x}%`, top: `${label.y}%` }}>
          {label.text}
        </span>
      ))}
    </div>
  );
}
