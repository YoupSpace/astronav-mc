import { describe, expect, it } from 'vitest';
import { dragCoefficients, estimateSettings, simulateFlight } from './flightModel';

const G = 9.81;
const reference = { liftoffMassG: 60, totalImpulseNs: 10, averageThrustN: 6, diameterMm: 25, drag: 'normal' as const };

const lifted = (inputs: Parameters<typeof estimateSettings>[0]) => {
  const estimate = estimateSettings(inputs);
  if (!estimate.liftsOff) throw new Error('expected the rocket to lift off');
  return estimate;
};

const within = (actual: number, expected: number, fraction: number) =>
  Math.abs(actual - expected) / expected < fraction;

describe('simulateFlight', () => {
  it('matches the drag-free constant-thrust formula', () => {
    const r = simulateFlight({
      liftoffMassKg: 0.1,
      propellantMassKg: 0,
      averageThrustN: 5,
      burnTimeS: 2,
      diameterM: 0.025,
      dragCoefficient: 0,
    });
    const a = 5 / 0.1 - G;
    const vb = a * 2;
    const expected = 0.5 * a * 2 ** 2 + vb ** 2 / (2 * G);
    expect(r.liftsOff).toBe(true);
    expect(within(r.apogeeM, expected, 0.02)).toBe(true);
    expect(within(r.maxSpeedMps, vb, 0.02)).toBe(true);
  });

  it('does not lift off a rocket heavier than its thrust', () => {
    const r = simulateFlight({
      liftoffMassKg: 1,
      propellantMassKg: 0,
      averageThrustN: 5,
      burnTimeS: 2,
      diameterM: 0.025,
      dragCoefficient: 0.6,
    });
    expect(r.liftsOff).toBe(false);
    expect(r.apogeeM).toBe(0);
  });
});

describe('estimateSettings', () => {
  it('lands the reference C6-5 flight near the manufacturer figure', () => {
    const { settings } = lifted(reference);
    expect(settings.estimatedHeightM).toBeGreaterThanOrEqual(300);
    expect(settings.estimatedHeightM).toBeLessThanOrEqual(450);
  });

  it('lowers apogee with more drag or weight and raises it with more impulse', () => {
    const height = (overrides: Partial<typeof reference> | { drag: 'sleek' | 'draggy' }) =>
      lifted({ ...reference, ...overrides }).settings.estimatedHeightM;
    expect(height({ drag: 'draggy' })).toBeLessThan(height({ drag: 'sleek' }));
    expect(height({ liftoffMassG: 80 })).toBeLessThan(height({}));
    expect(height({ totalImpulseNs: 12 })).toBeGreaterThan(height({}));
  });

  it('sets both margins to 30 percent rounded up', () => {
    const { settings } = lifted(reference);
    expect(settings.heightMarginM).toBe(Math.ceil(settings.estimatedHeightM * 0.3));
    expect(settings.speedMarginMps).toBe(Math.ceil(settings.estimatedSpeedMps * 0.3));
  });

  it('never estimates speed below any case', () => {
    const fastest = simulateFlight({
      liftoffMassKg: 0.06,
      propellantMassKg: 10 / (90 * G),
      averageThrustN: 6,
      burnTimeS: 10.5 / 6,
      diameterM: 0.025,
      dragCoefficient: dragCoefficients.normal * 0.75,
    });
    expect(lifted(reference).settings.estimatedSpeedMps).toBeGreaterThanOrEqual(Math.ceil(fastest.maxSpeedMps));
  });

  it('widens the result and omits thrust-to-weight when thrust is unknown', () => {
    const estimate = lifted({ ...reference, averageThrustN: undefined });
    expect(estimate.thrustToWeight).toBeUndefined();
    expect(estimate.burnTimeS).toBeUndefined();
    expect(estimate.apogeeHighM - estimate.apogeeLowM).toBe(2 * estimate.settings.heightMarginM);
  });

  it('warns when thrust-to-weight is below 5', () => {
    const estimate = lifted({ liftoffMassG: 100, totalImpulseNs: 10, averageThrustN: 4 });
    expect(estimate.thrustToWeight).toBeCloseTo(4.08, 2);
    expect(estimate.warnings).toContain('The motor may be too weak to leave the launch rod safely.');
  });

  it('reports a rocket that cannot lift off', () => {
    const estimate = estimateSettings({ liftoffMassG: 1000, totalImpulseNs: 10, averageThrustN: 6 });
    expect(estimate.liftsOff).toBe(false);
    expect(estimate.warnings).toContain('The motor is not strong enough to lift this rocket.');
  });

  it('finishes absurd inputs and caps the margins', () => {
    const estimate = lifted({ liftoffMassG: 20, totalImpulseNs: 100000, averageThrustN: 2000, propellantMassG: 10 });
    expect(estimate.settings.heightMarginM).toBeLessThanOrEqual(1000);
    expect(estimate.settings.speedMarginMps).toBeLessThanOrEqual(1000);
    expect(estimate.warnings).toContain('Near or above the speed of sound. This simple estimate is less accurate.');
    expect(Object.values(estimate.settings).every(Number.isFinite)).toBe(true);
    expect(estimate.applicable).toBe(false);
    expect(estimate.warnings).toContain(
      'These values are beyond what the flight computer accepts. Check the weight and impulse.',
    );
  });

  it('keeps the rocket mass positive when it was weighed without the motor', () => {
    const estimate = lifted({ liftoffMassG: 20, totalImpulseNs: 20 });
    expect(estimate.settings.estimatedHeightM).toBeLessThan(100000);
    expect(estimate.warnings).toContain('Check that the liftoff weight includes the motor.');
  });

  it('stays finite with a very large body', () => {
    const estimate = lifted({ ...reference, diameterMm: 10000 });
    expect(Object.values(estimate.settings).every(Number.isFinite)).toBe(true);
    expect(estimate.settings.estimatedSpeedMps).toBeLessThan(200);
  });

  it('marks ordinary flights as applicable', () => {
    expect(lifted(reference).applicable).toBe(true);
  });

  it('warns about a very low flight', () => {
    expect(lifted({ liftoffMassG: 200, totalImpulseNs: 1, averageThrustN: 10 }).warnings).toContain(
      'Very low flight — check the weight and impulse.',
    );
  });
});
