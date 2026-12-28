import { useUnits } from '../units/units';
import { formatValue } from '../utils/format';

export default function RocketReplay({
  roll,
  pitch,
  altitude,
  minimumAltitude,
  maximumAltitude,
  state,
}: {
  roll?: number;
  pitch?: number;
  altitude?: number;
  minimumAltitude?: number;
  maximumAltitude?: number;
  state?: string;
}) {
  const units = useUnits();
  const range = Math.max(1, (maximumAltitude ?? 1) - (minimumAltitude ?? 0));
  const altitudePosition = altitude == null ? 0 : Math.max(0, Math.min(1, (altitude - (minimumAltitude ?? 0)) / range));
  const rocketY = 224 - altitudePosition * 132;
  const boost = state?.toLowerCase() === 'boost';
  return (
    <figure className="rocket-replay">
      <div className="rocket-replay__head">
        <h2>Rocket attitude</h2>
        <span>{state ?? 'State unknown'}</span>
      </div>
      <svg
        viewBox="0 0 300 285"
        role="img"
        aria-label="Indicative recorded rocket pitch, roll, and altitude reconstruction"
      >
        <path className="rocket-replay__guide" d="M42 42V245M36 42H48M36 245H48M62 245H262" />
        <path className="rocket-replay__guide rocket-replay__guide--dash" d="M42 143H72M42 92H62M42 194H62" />
        <circle className="rocket-replay__roll-ring" cx="170" cy={rocketY} r="48" />
        <g transform={`rotate(${roll ?? 0} 170 ${rocketY})`}>
          <path className="rocket-replay__roll-marker" d={`M170 ${rocketY - 55}l-4 8h8z`} />
        </g>
        <g className="rocket-replay__vehicle" transform={`translate(170 ${rocketY}) rotate(${pitch ?? 0})`}>
          <path className="rocket-replay__body" d="M0-43C-13-29-14-10-12 25H12C14-10 13-29 0-43Z" />
          <path className="rocket-replay__band" d="M-12 5H12V15H-12Z" />
          <path className="rocket-replay__fin" d="M-11 17L-27 38L-9 29M11 17L27 38L9 29" />
          <path className={`rocket-replay__exhaust${boost ? ' is-active' : ''}`} d="M-7 29L0 48L7 29Z" />
        </g>
        <path className="rocket-replay__altitude-marker" d={`M34 ${rocketY}h16`} />
        <text className="rocket-replay__text" x="22" y="26">
          ALTITUDE
        </text>
        <text className="rocket-replay__value" x="62" y="267">
          {formatValue(units.show('length', altitude), units.label('length'))}
        </text>
        <text className="rocket-replay__text" x="222" y="29">
          PITCH
        </text>
        <text className="rocket-replay__value" x="222" y="44">
          {formatValue(pitch, '°')}
        </text>
        <text className="rocket-replay__text" x="222" y="62">
          ROLL
        </text>
        <text className="rocket-replay__value" x="222" y="77">
          {formatValue(roll, '°')}
        </text>
      </svg>
      <figcaption>Recorded roll, pitch, and altitude only. Yaw and geographic trajectory are unavailable.</figcaption>
    </figure>
  );
}
