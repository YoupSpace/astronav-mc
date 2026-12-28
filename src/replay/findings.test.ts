import { describe, expect, it } from 'vitest';
import { flightFindings, headline, isProblem, problemsFirst, spinFinding, summarize } from './findings';

describe('flight findings', () => {
  it('explains a pyro the barometer blocked and a blocked vent', () => {
    const findings = summarize({
      PYRO_BLOCKED_REASON: 'baro_no_climb',
      BARO_CLIMB_M: '0.02',
      BARO_SEALED: 'YES (6.1 hPa/K on the pad)',
      ATTITUDE: 'gyro_limit',
      FAST_IMU_GAPS: '0',
      SAMPLE_GAPS: '0',
      LOW_BATTERY: 'NO',
      MIN_BATTERY_V: '4.18',
    });
    const byLabel = Object.fromEntries(findings.map(f => [f.label, f]));
    expect(byLabel.Pyro).toMatchObject({ value: 'Baro no climb', tone: 'critical' });
    expect(byLabel['Barometer climb']).toMatchObject({ value: '0.0 m', tone: 'critical' });
    expect(byLabel['Barometer vent']!.explanation).toContain('(6.1 hPa/K on the pad)');
    expect(byLabel['3D attitude']).toMatchObject({ tone: 'warning' });
    expect(byLabel.Timing).toMatchObject({ value: 'No gaps', tone: 'success' });
    expect(byLabel.Battery).toMatchObject({ value: 'Lowest 4.18 V', tone: 'success' });
    expect(byLabel['Log memory']).toBeUndefined();
  });

  it('shows the rocket name and explains a pyro held back by its delay', () => {
    const byLabel = Object.fromEntries(
      summarize({
        ROCKET_NAME: 'Falcon',
        APOGEE_PYRO_DELAY_S: '2.0',
        PYRO_BLOCKED_REASON: 'below_min_height_after_delay',
      }).map(f => [f.label, f]),
    );
    expect(byLabel.Rocket).toMatchObject({ value: 'Falcon' });
    expect(byLabel['Pyro delay']).toMatchObject({ value: '2.0 s' });
    expect(byLabel.Pyro).toMatchObject({ tone: 'warning' });
    expect(byLabel.Pyro!.explanation).toContain('shorter delay');
    const plain = summarize({ ROCKET_NAME: '', APOGEE_PYRO_DELAY_S: '0.0' }).map(f => f.label);
    expect(plain).not.toContain('Rocket');
    expect(plain).not.toContain('Pyro delay');
  });
  it('reports the spin in the climb next to the attitude', () => {
    expect(spinFinding({ turns: -2.34, maxRateDps: 851.4, clipped: false })).toMatchObject({
      value: '2.3 turns',
      tone: 'neutral',
    });
    expect(spinFinding({ turns: 1, maxRateDps: 360, clipped: false }).value).toBe('1.0 turn');
    expect(spinFinding({ turns: 4, maxRateDps: 3276.7, clipped: true })).toMatchObject({ tone: 'warning' });
    const findings = flightFindings(
      { ATTITUDE: 'valid', LOW_BATTERY: 'NO' },
      { turns: 2, maxRateDps: 500, clipped: false },
    );
    expect(findings.map(finding => finding.label)).toEqual(['3D attitude', 'Spin in the climb', 'Battery']);
  });

  it('explains the accelerometer check of firmware v1.3', () => {
    const byLabel = Object.fromEntries(
      summarize({
        PYRO_BLOCKED_REASON: 'no_inertial_climb',
        APOGEE_TRIGGER: 'baro_override',
        INERTIAL: 'trusted',
        INERTIAL_PEAK_CLIMB_MPS: '2.4',
      }).map(f => [f.label, f]),
    );
    expect(byLabel.Pyro).toMatchObject({ value: 'No inertial climb', tone: 'warning' });
    expect(byLabel.Pyro!.explanation).toContain('handling');
    expect(byLabel['Apogee trigger']!.explanation).toContain('parachute may have come a little late');
    expect(byLabel['Apogee trigger']!.tone).toBe('warning');
    expect(byLabel['Accelerometer check']).toMatchObject({ value: 'Trusted', tone: 'success' });
    expect(byLabel['Accelerometer check']!.explanation).toContain('2.4 m/s');
    expect(summarize({ INERTIAL: 'accel_clipped' }, 'imperial')[0]).toMatchObject({
      value: 'Accel clipped',
      tone: 'warning',
    });
    expect(summarize({ INERTIAL: 'gap', INERTIAL_PEAK_CLIMB_MPS: '10' }, 'imperial')[0]!.explanation).toContain(
      '32.8 ft/s',
    );
    expect(
      summarize({ INERTIAL: 'trusted', INERTIAL_PEAK_CLIMB_MPS: '0.4', INERTIAL_PEAK_CLIMB_PAD_AXIS_MPS: '1.2' })[0]!
        .explanation,
    ).toContain('1.2 m/s');
    expect(summarize({ ATTITUDE: 'valid' }).map(f => f.label)).not.toContain('Accelerometer check');
  });

  it('has nothing to say about logs without a summary', () => {
    expect(flightFindings()).toEqual([]);
    expect(flightFindings({})).toEqual([]);
  });

  it('puts the worst problem first and says in its title that the pyro did not fire', () => {
    const findings = summarize({ ATTITUDE: 'gyro_limit', BARO_SEALED: 'NO', PYRO_BLOCKED_REASON: 'baro_unreliable' });
    const sorted = problemsFirst(findings);
    expect(sorted.map(finding => finding.label)).toEqual(['Pyro', '3D attitude', 'Barometer vent']);
    expect(sorted.filter(isProblem).map(headline)).toEqual(['The pyro did not fire', '3D attitude: gyro limit']);
  });
});
