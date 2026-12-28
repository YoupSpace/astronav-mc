import { describe, expect, it } from 'vitest';
import { fromDisplay, toDisplay, unitLabel } from './units';

describe('units', () => {
  it('leaves metric untouched', () => {
    expect(toDisplay('length', 123.4, 'metric')).toBe(123.4);
    expect(fromDisplay('speed', 50, 'metric')).toBe(50);
  });
  it('converts to feet, feet per second and Fahrenheit and back', () => {
    expect(toDisplay('length', 0.3048, 'imperial')).toBeCloseTo(1, 10);
    expect(toDisplay('speed', 10, 'imperial')).toBeCloseTo(32.8084, 4);
    expect(toDisplay('temperature', 100, 'imperial')).toBeCloseTo(212, 10);
    expect(toDisplay('temperature', -40, 'imperial')).toBeCloseTo(-40, 10);
    for (const quantity of ['length', 'speed', 'temperature'] as const)
      expect(fromDisplay(quantity, toDisplay(quantity, 17.3, 'imperial'), 'imperial')).toBeCloseTo(17.3, 10);
  });
  it('labels each quantity', () => {
    expect(['length', 'speed', 'temperature'].map(q => unitLabel(q as 'length', 'imperial'))).toEqual([
      'ft',
      'ft/s',
      '°F',
    ]);
    expect(unitLabel('speed', 'metric')).toBe('m/s');
  });
});
