import { create } from 'zustand';

/**
 * Display units. The Nano, Settings.ini and the flight logs always use metric; only what
 * Mission Control shows (and what you type into it) is converted.
 */
export type UnitSystem = 'metric' | 'imperial';
/** length: m / ft, speed: m/s / ft/s, temperature: °C / °F. */
export type Quantity = 'length' | 'speed' | 'temperature';

const KEY = 'astronav.units';
const FEET_PER_METER = 1 / 0.3048;

function storedSystem(): UnitSystem {
  try {
    return localStorage.getItem(KEY) === 'imperial' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

interface UnitState {
  system: UnitSystem;
  setSystem: (system: UnitSystem) => void;
}
export const useUnitStore = create<UnitState>(set => ({
  system: storedSystem(),
  setSystem: system => {
    try {
      localStorage.setItem(KEY, system);
    } catch {
      /* the choice still applies until restart */
    }
    set({ system });
  },
}));

const labels: Record<Quantity, Record<UnitSystem, string>> = {
  length: { metric: 'm', imperial: 'ft' },
  speed: { metric: 'm/s', imperial: 'ft/s' },
  temperature: { metric: '°C', imperial: '°F' },
};

export const unitLabel = (quantity: Quantity, system: UnitSystem) => labels[quantity][system];

/** Metric value (m, m/s, °C) to the value shown in `system`. */
export function toDisplay(quantity: Quantity, value: number, system: UnitSystem): number {
  if (system === 'metric') return value;
  return quantity === 'temperature' ? (value * 9) / 5 + 32 : value * FEET_PER_METER;
}

/** Value shown in `system` back to metric (m, m/s, °C). */
export function fromDisplay(quantity: Quantity, value: number, system: UnitSystem): number {
  if (system === 'metric') return value;
  return quantity === 'temperature' ? ((value - 32) * 5) / 9 : value / FEET_PER_METER;
}

/** Converter bound to the chosen system; null and undefined pass through. */
export function useUnits() {
  const system = useUnitStore(state => state.system);
  return {
    system,
    label: (quantity: Quantity) => unitLabel(quantity, system),
    show: <T extends number | null | undefined>(quantity: Quantity, value: T): T =>
      (value == null || !Number.isFinite(value) ? value : toDisplay(quantity, value, system)) as T,
  };
}
