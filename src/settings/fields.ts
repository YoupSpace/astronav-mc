import type { Settings } from '../types';
import { toDisplay, unitLabel, type Quantity, type UnitSystem } from '../units/units';

export type FieldKey = keyof Settings;
// Firmware v1.2.6 and later refuse anything lower, so the application never writes it either.
export const MIN_PYRO_FIRE_HEIGHT_M = 5;
export const groups = ['Estimate', 'Launch and recovery', 'Board'] as const;
type Group = (typeof groups)[number];
type Option = { value: string; label: string };
export type Field = {
  key: FieldKey;
  label: string;
  description: string;
  unit: string;
  range?: string;
  min?: number;
  max?: number;
  group: Group;
  boolean?: boolean;
  options?: Option[];
  text?: { maxLength: number };
  /** Shown and typed in the chosen units; stored in metric. */ quantity?: Quantity;
  /** Only matters while the apogee pyro is enabled. */ pyro?: boolean;
  warning?: (value: number | string | boolean) => string | undefined;
};
/** Same limit and characters as the firmware: printable ASCII without ; # = [ ] " and \. */
const ROCKET_NAME_MAX_LENGTH = 24;
export const rocketNameProblem = (name: string) => {
  if (name.length > ROCKET_NAME_MAX_LENGTH) return `Use at most ${ROCKET_NAME_MAX_LENGTH} characters`;
  const bad = [...name].find(c => c < ' ' || c > '~' || ';#=[]"\\'.includes(c));
  return bad
    ? `“${bad}” is not allowed. Use letters, digits, spaces and most punctuation, but not ; # = [ ] " or \\.`
    : '';
};
const ledModeOptions: Option[] = [
  { value: 'BOTH', label: 'Both LEDs' },
  { value: 'LED1', label: 'LED 1 only' },
  { value: 'LED2', label: 'LED 2 only' },
  { value: 'OFF', label: 'Off' },
];
// A board with one status LED (Nano v1.1) lights it for every mode except OFF, so it only gets On and Off.
// On keeps whichever lit mode the file already holds, so loading such a file is not an unsaved change.
export const singleLedOptions = (current: string | undefined): Option[] => [
  { value: current === 'LED1' || current === 'LED2' ? current : 'BOTH', label: 'On' },
  { value: 'OFF', label: 'Off' },
];
export const fields: Field[] = [
  {
    key: 'estimatedHeightM',
    quantity: 'length',
    label: 'Estimated altitude',
    description: 'Expected flight altitude used by the flight computer.',
    unit: 'm',
    range: '0–100000',
    min: 0,
    max: 100000,
    group: 'Estimate',
  },
  {
    key: 'heightMarginM',
    quantity: 'length',
    label: 'Altitude margin',
    description: 'Extra altitude allowance around the estimate.',
    unit: 'm',
    range: '0–1000',
    min: 0,
    max: 1000,
    group: 'Estimate',
  },
  {
    key: 'estimatedSpeedMps',
    quantity: 'speed',
    label: 'Estimated speed',
    description: 'Expected vertical speed used by flight estimation.',
    unit: 'm/s',
    range: '0–3000',
    min: 0,
    max: 3000,
    group: 'Estimate',
  },
  {
    key: 'speedMarginMps',
    quantity: 'speed',
    label: 'Speed margin',
    description: 'Extra speed allowance around the estimate.',
    unit: 'm/s',
    range: '0–1000',
    min: 0,
    max: 1000,
    group: 'Estimate',
  },
  {
    key: 'launchThresholdG',
    label: 'Launch threshold',
    description: 'Acceleration threshold used to detect launch.',
    unit: 'g',
    range: '1.15–4.00',
    min: 1.15,
    max: 4,
    group: 'Launch and recovery',
  },
  {
    key: 'firePyroApogee',
    label: 'Fire apogee pyro',
    description:
      'Enables the apogee pyro output. Keep disabled unless the recovery system is connected and configured.',
    unit: '',
    group: 'Launch and recovery',
    boolean: true,
  },
  {
    key: 'minPyroFireHeightM',
    quantity: 'length',
    pyro: true,
    label: 'Minimum pyro height',
    description:
      'The pyro never fires unless the rocket climbed at least this high above the launch point. This protects people handling an armed rocket if a bump is mistaken for a launch. You can raise it, but never below 5 m.',
    unit: 'm',
    range: '5–10000',
    min: MIN_PYRO_FIRE_HEIGHT_M,
    max: 10000,
    group: 'Launch and recovery',
  },
  {
    key: 'apogeePyroDelayS',
    pyro: true,
    label: 'Pyro delay after apogee',
    description:
      'Seconds between apogee and the pyro. 0 fires at apogee. A short delay lets a fast rocket slow down, so the parachute is less likely to tear. The rocket falls during the delay: when it ends, the rocket must still be above the minimum pyro height, otherwise the pyro does not fire.',
    unit: 's',
    range: '0–10',
    min: 0,
    max: 10,
    group: 'Launch and recovery',
    warning: value =>
      typeof value === 'number' && value > 0
        ? `The pyro fires ${value} s after apogee, and only if the rocket is then still above the minimum pyro height. On a low flight a long delay means no deployment.`
        : undefined,
  },
  {
    key: 'rocketName',
    label: 'Rocket name',
    description:
      'A name for this rocket. It is written in every flight log, so flights of different rockets are easy to tell apart. Leave empty for none.',
    unit: '',
    range: `up to ${ROCKET_NAME_MAX_LENGTH} characters`,
    group: 'Board',
    text: { maxLength: ROCKET_NAME_MAX_LENGTH },
  },
  {
    key: 'ledBrightnessPct',
    label: 'Status LED brightness',
    description: 'Brightness of the status LEDs. A lower value uses a little less power.',
    unit: '%',
    range: '1–100',
    min: 1,
    max: 100,
    group: 'Board',
  },
  {
    key: 'ledMode',
    label: 'Status LEDs',
    description:
      'Which status LEDs are used. Fewer LEDs use a little less power. With Off the board shows no status at all.',
    unit: '',
    group: 'Board',
    options: ledModeOptions,
    warning: value =>
      value === 'OFF' ? 'The board shows no status light, not even when it is armed or something is wrong.' : undefined,
  },
];

export const roundTenth = (value: number) => Math.round(value * 10) / 10;
/** A stored (metric) value as the text the form shows. Metric keeps the exact value. */
export const displayText = (field: Field, value: Settings[FieldKey], system: UnitSystem) =>
  value == null
    ? ''
    : field.quantity && typeof value === 'number' && system !== 'metric'
      ? String(roundTenth(toDisplay(field.quantity, value, system)))
      : String(value);
export const toForm = (settings: Settings, system: UnitSystem) =>
  Object.fromEntries(fields.map(field => [field.key, displayText(field, settings[field.key], system)])) as Record<
    FieldKey,
    string
  >;
/** The field as shown: unit, limits and range text in the chosen units (limits rounded to 0.1). */
export const inUnits = (field: Field, system: UnitSystem): Field => {
  if (!field.quantity || system === 'metric') return field;
  const show = (value?: number) => (value == null ? undefined : roundTenth(toDisplay(field.quantity!, value, system)));
  const min = show(field.min),
    max = show(field.max);
  return { ...field, unit: unitLabel(field.quantity, system), min, max, range: `${min ?? ''}–${max ?? ''}` };
};
export const parseValue = (raw: string): number | null => {
  const normalized = raw.trim().replace(',', '.');
  return normalized === '' ? null : Number(normalized);
};
