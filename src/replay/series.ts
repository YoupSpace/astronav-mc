import type { Sample, Transition } from '../types';
import { toDisplay, type Quantity, type UnitSystem } from '../units/units';

export type TelemetryKey =
  | 'altitudeM'
  | 'verticalVelocityMps'
  | 'temperatureC'
  | 'pressureHpa'
  | 'rollDeg'
  | 'pitchDeg'
  | 'accelX'
  | 'accelY'
  | 'accelZ'
  | 'gyroX'
  | 'gyroY'
  | 'gyroZ';
export interface ChartSeries {
  key: TelemetryKey;
  label: string;
  color: string;
}
/** One chart of the replay: a strip in the stack, or the same data enlarged. */
export interface ChartInfo {
  title: string;
  unit: string;
  /** Converts the values and the unit to the chosen units. */
  quantity?: Quantity;
  series: ChartSeries[];
  samples: Sample[];
  note?: string;
  /** One extra value next to the lines, such as the length of a vector. */
  total?: (sample: Sample) => number | undefined;
  /** Share of the height of the stack. */
  weight: number;
}

const gyroAxis = { gyroX: 0, gyroY: 1, gyroZ: 2 } as const;
const accelAxis = { accelX: 0, accelY: 1, accelZ: 2 } as const;
function valueFor(sample: Sample, key: TelemetryKey): number | undefined {
  if (key === 'gyroX' || key === 'gyroY' || key === 'gyroZ') return sample.gyroDps?.[gyroAxis[key]];
  if (key === 'accelX' || key === 'accelY' || key === 'accelZ') return sample.accelerationG?.[accelAxis[key]];
  return sample[key];
}

/** The value of one line in the units that are shown. */
export function displayValue(
  { quantity }: Pick<ChartInfo, 'quantity'>,
  sample: Sample,
  key: TelemetryKey,
  system: UnitSystem,
) {
  const value = valueFor(sample, key);
  return quantity && value != null ? toDisplay(quantity, value, system) : value;
}

/** Marks the phase names that do not run into the previous one shown, at 12px text on `width` pixels. */
export function labelsThatFit(transitions: Transition[], range: number, width: number) {
  let free = -Infinity;
  return transitions.map(({ timestampMs, state }) => {
    const at = (timestampMs / range) * width;
    if (at < free) return false;
    free = at + state.length * 7 + 12;
    return true;
  });
}

/** A round step (1, 2 or 5 times a power of ten) that divides `range` in at most `parts` parts. */
export function roundStep(range: number, parts: number) {
  const power = 10 ** Math.floor(Math.log10(range / parts));
  return power * ([1, 2, 5].find(factor => factor * power * parts >= range) ?? 10);
}

/** The smallest round range that holds every value. */
export function roundRange(values: Iterable<number>): [number, number] | undefined {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (min > max) return undefined;
  const step = roundStep(max - min || 1, 4);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  // Rounds away the error of the division, such as 0.30000000000000004.
  return [Number(low.toPrecision(12)), Number((high === low ? low + step : high).toPrecision(12))];
}

/** SVG path of one line. Each pixel column keeps its lowest and highest value, so a short peak stays visible. */
export function linePath(
  points: Iterable<readonly [number, number | undefined]>,
  x: (time: number) => number,
  y: (value: number) => number,
) {
  let path = '';
  let column: { x: number; first: number; min: number; max: number; last: number } | undefined;
  let pen = 'M';
  const flush = () => {
    if (!column) return;
    const { x: at, first, min, max, last } = column;
    for (const value of first <= last ? [first, min, max, last] : [first, max, min, last]) {
      path += `${pen}${at} ${y(value).toFixed(1)}`;
      pen = 'L';
    }
    column = undefined;
  };
  for (const [time, value] of points) {
    if (value == null) {
      flush();
      pen = 'M';
      continue;
    }
    const at = Math.round(x(time));
    if (column?.x === at) {
      column.min = Math.min(column.min, value);
      column.max = Math.max(column.max, value);
      column.last = value;
    } else {
      flush();
      column = { x: at, first: value, min: value, max: value, last: value };
    }
  }
  flush();
  return path;
}
