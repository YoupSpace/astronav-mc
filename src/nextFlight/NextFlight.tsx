import type { Settings } from '../types';
import { useUnits } from '../units/units';
import { formatNumber } from '../utils/format';
import { useSize } from '../utils/useSize';
import { pyroPlan, scaleTop } from './plan';

const TOP = 56;
const BOTTOM = 50;
/** Below this width the range label moves under the ground line, away from the apogee label. */
const NARROW = 480;
/** Room at the right edge for the pyro limit label, so the descent does not run through it. */
const LABEL_SPACE = 175;

/** A sketch of the flight the settings describe. `active` marks the part a setting belongs to. */
export default function NextFlight({ settings, active }: { settings: Partial<Settings>; active?: keyof Settings }) {
  const [ref, { width, height }] = useSize({ width: 720, height: 340 });
  const units = useUnits();
  const { estimatedHeightM: estimate, heightMarginM, estimatedSpeedMps, launchThresholdG } = settings;
  const length = (value: number) => formatNumber(units.show('length', value), value < 100 ? 1 : 0);
  if (!estimate)
    return (
      <div className="next-flight next-flight--empty" ref={ref}>
        <p>Set an estimated altitude to see the flight.</p>
      </div>
    );

  const margin = heightMarginM ?? 0;
  const low = Math.max(0, estimate - margin);
  const high = estimate + margin;
  const ground = height - BOTTOM;
  const top = scaleTop(settings);
  const y = (value: number) => ground - Math.min(1, value / top) * (ground - TOP);
  const launchX = Math.max(56, width * 0.13);
  const apogeeX = width * 0.43;
  const apogeeY = y(estimate);
  const landingX = Math.max(width * 0.7, Math.min(width * 0.88, width - LABEL_SPACE));
  const climbX = launchX + (apogeeX - launchX) * 0.55;
  const minimum = settings.firePyroApogee ? settings.minPyroFireHeightM : undefined;
  const minimumY = minimum == null ? 0 : y(minimum);
  const narrow = width < NARROW;
  const pyro = pyroPlan(settings);
  const on = (...keys: (keyof Settings)[]) => (active && keys.includes(active) ? ' is-active' : '');
  const metres = units.label('length');
  const range = `${length(low)} to ${length(high)} ${metres}`;
  const speed =
    estimatedSpeedMps == null
      ? undefined
      : `${formatNumber(units.show('speed', estimatedSpeedMps))} ${units.label('speed')}`;
  const summary = [
    launchThresholdG != null && `Launch is detected at ${formatNumber(launchThresholdG, 2)} g.`,
    speed && `Expected speed ${speed}.`,
    `Apogee at about ${length(estimate)} ${metres}, expected range ${range}: ${pyro.text}.`,
    minimum != null && `No pyro below ${length(minimum)} ${metres}.`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="next-flight" ref={ref}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
        <g className={`next-flight__range${on('heightMarginM')}`}>
          <rect y={y(high)} width={width} height={Math.max(1, y(low) - y(high))} />
          <path d={`M0 ${y(high)}H${width}M0 ${y(low)}H${width}`} />
          {!narrow && (
            <text x={width - 8} y={y(high) - 8} textAnchor="end">
              Expected range {range}
            </text>
          )}
        </g>
        <path className="next-flight__ground" d={`M0 ${ground}H${width}`} />
        <path
          className="next-flight__descent"
          d={`M${apogeeX} ${apogeeY}C${apogeeX + width * 0.1} ${apogeeY} ${landingX * 0.82} ${ground - (ground - apogeeY) * 0.5} ${landingX} ${ground}`}
        />
        <path
          className="next-flight__climb"
          d={`M${launchX} ${ground}C${launchX + (apogeeX - launchX) * 0.2} ${ground - (ground - apogeeY) * 0.6} ${apogeeX - (apogeeX - launchX) * 0.45} ${apogeeY} ${apogeeX} ${apogeeY}`}
        />
        {minimum != null && (
          <g className={`next-flight__minimum${on('minPyroFireHeightM')}`}>
            <path d={`M0 ${minimumY}H${width}`} />
            <text x={width - 8} y={minimumY < apogeeY + 40 ? minimumY + 18 : minimumY - 8} textAnchor="end">
              No pyro below {length(minimum)} {metres}
            </text>
          </g>
        )}
        <circle className="next-flight__point" cx={launchX} cy={ground} r="5" />
        <circle className="next-flight__point" cx={apogeeX} cy={apogeeY} r="5" />
        <g className={`next-flight__label${on('launchThresholdG')}`} textAnchor="middle">
          <text className="next-flight__name" x={launchX} y={ground + 22}>
            Launch
          </text>
          {launchThresholdG != null && (
            <text x={launchX} y={ground + 40}>
              detected at {formatNumber(launchThresholdG, 2)} g
            </text>
          )}
        </g>
        {narrow && (
          <g className={`next-flight__label${on('heightMarginM')}`} textAnchor="end">
            <text className="next-flight__name" x={width - 8} y={ground + 22}>
              {range}
            </text>
            <text x={width - 8} y={ground + 40}>
              expected range
            </text>
          </g>
        )}
        <g className="next-flight__label" textAnchor="middle">
          <text className={`next-flight__name${on('estimatedHeightM')}`} x={apogeeX} y={apogeeY - 32}>
            Apogee, about {length(estimate)} {metres}
          </text>
          <text
            className={`${pyro.warning ? 'next-flight__warning' : ''}${on('firePyroApogee', 'apogeePyroDelayS')}`}
            x={apogeeX}
            y={apogeeY - 14}
          >
            {pyro.text}
          </text>
        </g>
        {speed && ground - apogeeY > 70 && (
          <g className={`next-flight__label${on('estimatedSpeedMps', 'speedMarginMps')}`}>
            <text className="next-flight__name" x={climbX} y={ground - (ground - apogeeY) * 0.42}>
              {speed}
            </text>
            <text x={climbX} y={ground - (ground - apogeeY) * 0.42 + 18}>
              expected speed
              {active === 'speedMarginMps' && settings.speedMarginMps != null
                ? ` ± ${formatNumber(units.show('speed', settings.speedMarginMps))}`
                : ''}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
