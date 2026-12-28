import type { ClimbSpin } from './attitude';
import { toDisplay, unitLabel, type UnitSystem } from '../units/units';

type Tone = 'success' | 'warning' | 'critical' | 'neutral';
export interface Finding {
  label: string;
  /** Label for the bar above the charts, where all checks share one row. */
  short?: string;
  value: string;
  tone: Tone;
  explanation: string;
}

const pyroReasons: Record<string, [Tone, string]> = {
  none: ['success', 'Nothing held the pyro back.'],
  disabled: ['neutral', 'FIRE_PYRO_APOGEE was FALSE, so the pyro was never armed for apogee.'],
  no_apogee: ['warning', 'The Nano never detected apogee, so it had no moment to fire.'],
  baro_unreliable: ['critical', 'The barometer was marked unreliable, so firing was blocked as a safety measure.'],
  baro_no_climb: [
    'critical',
    'The barometer did not see the rocket climb, so firing was blocked. Check the sensor vent for dirt or flux.',
  ],
  below_min_height: ['warning', 'Apogee was lower than MIN_PYRO_FIRE_HEIGHT_M, so firing was blocked.'],
  below_min_height_after_delay: [
    'warning',
    'When the pyro delay ended, the rocket had already fallen below MIN_PYRO_FIRE_HEIGHT_M, so firing was blocked. Use a shorter delay.',
  ],
  delay_pending: [
    'warning',
    'The flight ended before the pyro delay was over, so the pyro never fired. Use a shorter delay.',
  ],
  no_inertial_climb: [
    'warning',
    'The accelerometer never saw the rocket climb at 8 m/s or more, so this was handling, not a flight, and firing was blocked.',
  ],
};
const apogeeTriggers: Record<string, string> = {
  velocity: 'Vertical speed went from climbing to falling.',
  drop: 'Altitude dropped far enough below the peak.',
  peak_hold: 'Altitude stopped rising for long enough.',
  baro_descent: 'The barometer showed a steady descent.',
  baro_override:
    'The accelerometer still said the rocket was climbing, but the barometer showed a clear descent for 2 seconds, so apogee was declared anyway. The parachute may have come a little late.',
  none: 'No apogee was detected.',
};
const attitudeReasons: Record<string, string> = {
  valid: 'The 200 Hz gyro attitude stayed trustworthy for the whole flight.',
  gyro_limit: 'The gyro went past its range (±4000 °/s), so the 3D attitude is unreliable from that point.',
  gap: 'The gyro missed samples, so the 3D attitude is unreliable from that point.',
  not_levelled: 'The attitude was never levelled on the pad; keep the rocket still before launch.',
  bias_unverified: 'The gyro bias could not be checked on the pad.',
  stale_level: 'The pad levelling was too old at launch.',
  no_gyro_lpf: 'The gyro filter was not set up, so the attitude was not tracked.',
};

const inertialReasons: Record<string, [Tone, string]> = {
  trusted: [
    'success',
    'The accelerometer climb estimate stayed trustworthy, so it double-checked the barometer for the whole flight.',
  ],
  gap: [
    'warning',
    'The accelerometer missed readings, so the Nano used only the barometer to find apogee from that point.',
  ],
  accel_clipped: [
    'warning',
    'An accelerometer axis came close to its 32 g limit, so the Nano used only the barometer to find apogee from that point.',
  ],
};

const words = (code: string) => code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, ' ');
const count = (value: string | undefined) => (value == null || value === '' ? undefined : Number(value));

/** Turns the `# KEY=value` lines a flight log starts with into findings worth reading after a flight. */
export function summarize(summary: Record<string, string>, system: UnitSystem = 'metric'): Finding[] {
  const findings: Finding[] = [];
  const rocket = summary.ROCKET_NAME?.trim();
  if (rocket)
    findings.push({
      label: 'Rocket',
      value: rocket,
      tone: 'neutral',
      explanation: 'ROCKET_NAME set on the Nano when this flight was logged.',
    });
  const pyro = summary.PYRO_BLOCKED_REASON;
  if (pyro != null) {
    const [tone, explanation] = pyroReasons[pyro] ?? ['neutral', 'Reason reported by the firmware.'];
    findings.push({
      label: 'Pyro',
      value: pyro === 'none' ? 'Not blocked' : words(pyro),
      tone,
      explanation,
    });
  }
  const delay = count(summary.APOGEE_PYRO_DELAY_S);
  if (delay != null && Number.isFinite(delay) && delay > 0)
    findings.push({
      label: 'Pyro delay',
      value: `${delay.toFixed(1)} s`,
      tone: 'neutral',
      explanation:
        'The pyro was set to fire this long after apogee, if the rocket was then still above MIN_PYRO_FIRE_HEIGHT_M.',
    });
  const trigger = summary.APOGEE_TRIGGER;
  if (trigger != null)
    findings.push({
      label: 'Apogee trigger',
      value: words(trigger),
      tone: trigger === 'none' || trigger === 'baro_override' ? 'warning' : 'neutral',
      explanation: apogeeTriggers[trigger] ?? 'How the firmware decided the rocket reached apogee.',
    });
  const climb = count(summary.BARO_CLIMB_M);
  if (climb != null && Number.isFinite(climb))
    findings.push({
      label: 'Barometer climb',
      short: 'Baro climb',
      value: `${toDisplay('length', climb, system).toFixed(1)} ${unitLabel('length', system)}`,
      tone: climb < 1 ? 'critical' : 'success',
      explanation:
        climb < 1
          ? 'The barometer barely moved during the flight. It did not see the climb.'
          : 'How far the barometer climbed above the pad: proof that it saw the flight.',
    });
  const sealed = summary.BARO_SEALED;
  if (sealed != null) {
    const yes = sealed.startsWith('YES');
    findings.push({
      label: 'Barometer vent',
      short: 'Baro vent',
      value: yes ? 'Suspect' : 'OK',
      tone: yes ? 'critical' : 'success',
      explanation: yes
        ? `On the pad the pressure followed the temperature ${sealed.replace(/^YES\s*/, '')}. The sensor vent is probably blocked; clean it before the next flight.`
        : 'On the pad the pressure did not follow the temperature.',
    });
  }
  const inertial = summary.INERTIAL;
  if (inertial != null) {
    const [tone, explanation] = inertialReasons[inertial] ?? ['neutral', 'Reason reported by the firmware.'];
    const peaks = [count(summary.INERTIAL_PEAK_CLIMB_MPS), count(summary.INERTIAL_PEAK_CLIMB_PAD_AXIS_MPS)].filter(
      (v): v is number => v != null && Number.isFinite(v),
    );
    const speed = peaks.length
      ? ` Highest climb speed it measured: ${toDisplay('speed', Math.max(...peaks), system).toFixed(1)} ${unitLabel('speed', system)}.`
      : '';
    findings.push({
      label: 'Accelerometer check',
      short: 'Accelerometer',
      value: inertial === 'trusted' ? 'Trusted' : words(inertial),
      tone,
      explanation: explanation + speed,
    });
  }
  const attitude = summary.ATTITUDE;
  if (attitude != null)
    findings.push({
      label: '3D attitude',
      value: attitude === 'valid' ? 'Valid' : words(attitude),
      tone: attitude === 'valid' ? 'success' : 'warning',
      explanation: attitudeReasons[attitude] ?? 'Reason reported by the firmware.',
    });
  const gaps =
    (count(summary.FAST_IMU_GAPS) ?? 0) + (count(summary.SAMPLE_GAPS) ?? 0) + (count(summary.FAST_IMU_READ_FAILS) ?? 0);
  if (summary.FAST_IMU_GAPS != null || summary.SAMPLE_GAPS != null)
    findings.push({
      label: 'Timing',
      value: gaps ? `${gaps} gaps` : 'No gaps',
      tone: gaps ? 'warning' : 'success',
      explanation: gaps
        ? 'Some sensor readings came late or failed. A few are harmless; many point at a loose connection or overload.'
        : 'Every sensor reading arrived on time.',
    });
  const lowBattery = summary.LOW_BATTERY;
  if (lowBattery != null)
    findings.push({
      label: 'Battery',
      value:
        lowBattery === 'YES'
          ? 'Low'
          : summary.MIN_BATTERY_V && summary.MIN_BATTERY_V !== 'none'
            ? `Lowest ${summary.MIN_BATTERY_V} V`
            : 'OK',
      tone: lowBattery === 'YES' ? 'critical' : 'success',
      explanation:
        lowBattery === 'YES'
          ? 'The battery dropped below the safe level. Charge it before flying again.'
          : 'The battery stayed above the safe level.',
    });
  const dropped = count(summary.RAM_DROPPED_SAMPLES);
  if (dropped)
    findings.push({
      label: 'Log memory',
      value: `${dropped} rows lost`,
      tone: 'warning',
      explanation: 'The flight was longer than the log memory, so the newest rows were dropped.',
    });
  return findings;
}

/** How much the rocket rolled about its long axis on the way up, from the logged gyro. */
export function spinFinding(spin: ClimbSpin): Finding {
  const turns = Math.abs(spin.turns);
  const rate = Math.round(spin.maxRateDps);
  return {
    label: 'Spin in the climb',
    short: 'Spin',
    value: `${turns < 10 ? turns.toFixed(1) : Math.round(turns)} ${turns >= 0.95 && turns < 1.05 ? 'turn' : 'turns'}`,
    tone: spin.clipped ? 'warning' : 'neutral',
    explanation: spin.clipped
      ? `At least that much: the gyro went past its range, so the real spin was faster than the ${rate} °/s logged.`
      : `Roll about the long axis from launch to apogee, at most ${rate} °/s. Uneven fins or a canted motor make a rocket spin.`,
  };
}

/** Everything the log says about the flight, with the spin next to the attitude it comes from. */
export function flightFindings(summary?: Record<string, string>, spin?: ClimbSpin, system?: UnitSystem): Finding[] {
  const findings = summary ? summarize(summary, system) : [];
  if (spin) {
    const after = findings.findIndex(finding => finding.label === '3D attitude');
    findings.splice(after < 0 ? findings.length : after + 1, 0, spinFinding(spin));
  }
  return findings;
}

export const isProblem = ({ tone }: Finding) => tone === 'critical' || tone === 'warning';

const rank: Record<Tone, number> = { critical: 0, warning: 1, neutral: 2, success: 2 };
export const problemsFirst = (findings: Finding[]) => [...findings].sort((a, b) => rank[a.tone] - rank[b.tone]);

/** A problem as a title. The reason codes of the pyro say why it did not fire, but not that it did not. */
export const headline = ({ label, value }: Finding) =>
  label === 'Pyro' ? 'The pyro did not fire' : `${label}: ${value.toLowerCase()}`;
