import { roundStep } from '../replay/series';
import type { Analysis, Sample } from '../types';
import { useUnits } from '../units/units';
import { formatNumber } from '../utils/format';
import { useSize } from '../utils/useSize';
import type { Estimated, FlownFlight } from './flights';

const LEFT = 46;
const RIGHT = 10;
const TOP = 44;
const BOTTOM = 30;
const SIZE = { width: 720, height: 340 };

const steps = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, index) => from + index * step);

/** The name under a column, shortened when it does not fit. The full name stays in the tooltip. */
const columnName = ({ label, short }: FlownFlight, width: number) => {
  const letters = Math.floor(width / 8);
  const text = label.length > letters ? short : label;
  return text.length > letters ? `${text.slice(0, letters - 1)}…` : text;
};

function Grid({
  values,
  y,
  width,
  label,
}: {
  values: number[];
  y: (v: number) => number;
  width: number;
  label: (v: number) => string;
}) {
  return values.map(value => (
    <g key={value}>
      <path
        className={value === 0 ? 'flight-chart__zero' : 'flight-chart__grid'}
        d={`M${LEFT} ${y(value)}H${width - RIGHT}`}
      />
      <text x={LEFT - 8} y={y(value) + 4} textAnchor="end">
        {label(value)}
      </text>
    </g>
  ));
}

/** Altitude above the launch point during one flight. */
export function AltitudeOverTime({ samples, analysis }: { samples: Sample[]; analysis: Analysis }) {
  const [ref, { width, height }] = useSize(SIZE);
  const units = useUnits();
  const launch = analysis.firstBoostTimestampMs ?? analysis.startTimestampMs;
  const landing = analysis.landingTimestampMs ?? analysis.endTimestampMs;
  const flown = samples.filter(
    sample => sample.altitudeM != null && sample.timestampMs >= launch && sample.timestampMs <= landing,
  );
  const pad = analysis.launchAltitudeM ?? flown[0]?.altitudeM ?? 0;
  const points = flown.map(sample => ({
    time: (sample.timestampMs - launch) / 1000,
    altitude: Math.max(0, units.show('length', sample.altitudeM! - pad) ?? 0),
  }));
  const peak = points.reduce((best, point) => (point.altitude > best.altitude ? point : best), {
    time: 0,
    altitude: 0,
  });
  const duration = Math.max(0.1, (landing - launch) / 1000);
  const top = Math.max(1, peak.altitude) * 1.08;
  const ground = height - BOTTOM;
  const x = (time: number) => LEFT + (time / duration) * (width - LEFT - RIGHT);
  const y = (altitude: number) => ground - (altitude / top) * (ground - TOP);
  const line = points.map(point => `${x(point.time).toFixed(1)} ${y(point.altitude).toFixed(1)}`).join('L');
  const end = x(peak.time) > width * 0.6;
  const labelX = x(peak.time) + (end ? -14 : 14);
  const apogee = `Apogee ${formatNumber(peak.altitude)} ${units.label('length')}`;
  const after = `${formatNumber(peak.time)} s after launch`;
  return (
    <div className="flight-chart" ref={ref}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Altitude during the flight. ${apogee}, ${after}.`}
      >
        <Grid
          values={steps(0, top, roundStep(top, 5))}
          y={y}
          width={width}
          label={value => formatNumber(value) ?? ''}
        />
        {steps(0, duration, roundStep(duration, 6)).map(time => (
          <text key={time} x={x(time)} y={ground + 20} textAnchor="middle">
            {formatNumber(time)} s
          </text>
        ))}
        {points.length > 1 && (
          <>
            <path
              className="flight-chart__area"
              d={`M${x(points[0]!.time)} ${ground}L${line}L${x(points.at(-1)!.time)} ${ground}Z`}
            />
            <path className="flight-chart__line" d={`M${line}`} />
            <circle className="flight-chart__point" cx={x(peak.time)} cy={y(peak.altitude)} r="5" />
          </>
        )}
        <g textAnchor={end ? 'end' : 'start'}>
          <text className="flight-chart__name" x={labelX} y={y(peak.altitude) - 22}>
            {apogee}
          </text>
          <text x={labelX} y={y(peak.altitude) - 4}>
            {after}
          </text>
        </g>
      </svg>
    </div>
  );
}

/** One bar per flight, with the highest one marked. */
export function AltitudeBars({ flights, best }: { flights: FlownFlight[]; best?: FlownFlight }) {
  const [ref, { width, height }] = useSize(SIZE);
  const units = useUnits();
  const shown = (flight: FlownFlight) => units.show('length', flight.apogeeM) ?? 0;
  const top = Math.max(1, ...flights.map(shown)) * 1.02;
  const ground = height - BOTTOM;
  const y = (altitude: number) => ground - (altitude / top) * (ground - TOP);
  const column = (width - LEFT - RIGHT) / flights.length;
  const bar = Math.min(56, column * 0.55);
  const text = (flight: FlownFlight) =>
    `${formatNumber(shown(flight), shown(flight) < 100 ? 1 : 0)} ${units.label('length')}`;
  return (
    <div className="flight-chart" ref={ref}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={flights.map(flight => `${flight.label}: ${text(flight)}`).join(', ')}
      >
        <Grid
          values={steps(0, top, roundStep(top, 5))}
          y={y}
          width={width}
          label={value => formatNumber(value) ?? ''}
        />
        {flights.map((flight, index) => {
          const middle = LEFT + column * (index + 0.5);
          const isBest = flight.key === best?.key;
          return (
            <g key={flight.key} textAnchor="middle">
              <title>{flight.label}</title>
              <rect
                className={`flight-chart__bar${isBest ? ' is-best' : ''}`}
                x={middle - bar / 2}
                y={y(shown(flight))}
                width={bar}
                height={Math.max(1, ground - y(shown(flight)))}
                rx="3"
              />
              <text className={isBest ? 'flight-chart__name' : undefined} x={middle} y={y(shown(flight)) - 9}>
                {text(flight)}
              </text>
              <text x={middle} y={ground + 20}>
                {columnName(flight, column)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const signed = (value: number) => {
  const text = formatNumber(value, 0) ?? '0';
  return value > 0 && text !== '0' ? `+${text}%` : `${text}%`;
};

/** How far each flight ended from its estimate, on top of the margin it was given. */
export function EstimateChart({ flights }: { flights: Estimated[] }) {
  const [ref, { width, height }] = useSize(SIZE);
  const limit = Math.max(10, ...flights.map(({ difference, margin }) => Math.max(Math.abs(difference), margin))) * 1.1;
  const step = roundStep(limit, 2);
  const ground = height - BOTTOM;
  const middleY = (TOP + ground) / 2;
  const y = (percent: number) => middleY - (percent / limit) * ((ground - TOP) / 2);
  const column = (width - LEFT - RIGHT) / flights.length;
  const band = Math.min(48, column * 0.5);
  const count = Math.floor(limit / step);
  return (
    <div className="flight-chart" ref={ref}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={flights
          .map(
            ({ flight, difference, inside }) =>
              `${flight.label}: ${signed(difference)}, ${inside ? 'inside' : 'outside'} the margin`,
          )
          .join('. ')}
      >
        <Grid values={steps(-count * step, count * step, step)} y={y} width={width} label={signed} />
        {flights.map(({ flight, difference, margin, inside }, index) => {
          const middle = LEFT + column * (index + 0.5);
          return (
            <g key={flight.key} textAnchor="middle">
              <title>{flight.label}</title>
              <rect
                className="flight-chart__margin"
                x={middle - band / 2}
                y={y(margin)}
                width={band}
                height={Math.max(1, y(-margin) - y(margin))}
                rx="3"
              />
              <circle
                className={inside ? 'flight-chart__point' : 'flight-chart__miss'}
                cx={middle}
                cy={y(difference)}
                r="6"
              />
              <text className="flight-chart__name" x={middle} y={y(difference) + (difference >= 0 ? -13 : 23)}>
                {signed(difference)}
              </text>
              <text x={middle} y={ground + 20}>
                {columnName(flight, column)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
