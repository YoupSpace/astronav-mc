import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useUnitStore } from '../units/units';
import NextFlight from './NextFlight';
import { pyroPlan, scaleTop } from './plan';

const settings = {
  estimatedHeightM: 320,
  heightMarginM: 96,
  estimatedSpeedMps: 90,
  speedMarginMps: 27,
  launchThresholdG: 2,
  firePyroApogee: true,
  minPyroFireHeightM: 20,
  apogeePyroDelayS: 0,
};

describe('pyroPlan', () => {
  it('names what the pyro does', () => {
    expect(pyroPlan(settings)).toEqual({ text: 'pyro fires at once' });
    expect(pyroPlan({ ...settings, apogeePyroDelayS: 1.5 }).text).toBe('pyro fires 1.5 s later if still high enough');
    expect(pyroPlan({ ...settings, firePyroApogee: false })).toEqual({ text: 'pyro is disabled' });
    expect(pyroPlan({ ...settings, firePyroApogee: null }).warning).toBe(true);
  });
  it('warns when the estimated altitude is below the pyro limit', () => {
    expect(pyroPlan({ ...settings, minPyroFireHeightM: 400 })).toEqual({
      text: 'too low for the pyro to fire',
      warning: true,
    });
  });
});

describe('scaleTop', () => {
  it('fits the range, and a pyro limit only up to one and a half times that', () => {
    expect(scaleTop(settings)).toBe(416);
    expect(scaleTop({ ...settings, minPyroFireHeightM: 500 })).toBe(500);
    expect(scaleTop({ ...settings, minPyroFireHeightM: 10000 })).toBe(624);
    expect(scaleTop({ ...settings, minPyroFireHeightM: 10000, firePyroApogee: false })).toBe(416);
  });
});

describe('NextFlight', () => {
  afterEach(() => useUnitStore.setState({ system: 'metric' }));
  it('describes the drawing in words', () => {
    render(<NextFlight settings={settings} />);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Launch is detected at 2 g. Expected speed 90 m/s. Apogee at about 320 m, expected range 224 to 416 m: pyro fires at once. No pyro below 20 m.',
    );
  });
  it('leaves out the pyro limit while the pyro is disabled', () => {
    render(<NextFlight settings={{ ...settings, firePyroApogee: false }} />);
    expect(screen.queryByText(/No pyro below/)).not.toBeInTheDocument();
    expect(screen.getByText('pyro is disabled')).toBeInTheDocument();
  });
  it('uses the chosen units', () => {
    useUnitStore.setState({ system: 'imperial' });
    render(<NextFlight settings={settings} />);
    expect(screen.getByText('Apogee, about 1,050 ft')).toBeInTheDocument();
  });
  it('never shows a range below the ground', () => {
    render(<NextFlight settings={{ ...settings, heightMarginM: 400 }} />);
    expect(screen.getByText('Expected range 0 to 720 m')).toBeInTheDocument();
  });
  it('asks for an estimated altitude when there is none', () => {
    render(<NextFlight settings={{ ...settings, estimatedHeightM: null }} />);
    expect(screen.getByText('Set an estimated altitude to see the flight.')).toBeInTheDocument();
  });
});
