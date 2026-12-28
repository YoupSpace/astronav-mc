import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const G = 9.81;
const STEP_S = 0.005;
const STEPS_PER_ROW = 10;
const PAD_S = 1.5;
const LANDED_S = 1;
const LAUNCH_ALTITUDE_M = 0.4;
const SEA_LEVEL_HPA = 1013.2;
const PYRO_PULSE_S = 1;

// `estimate` holds height, height margin, speed and speed margin. The first flight has none, so the app shows a log without estimates too.
// `pyroBlocked` is a flight with a blocked barometer vent, so the app has problems to report.
export const flights = [
  { thrustG: 7, burnS: 0.7, drag: 0.004, descentMps: 5.5, tiltDeg: 4, spinDps: 60 },
  { thrustG: 8, burnS: 0.8, drag: 0.004, descentMps: 5.5, tiltDeg: 5, spinDps: 90, estimate: [100, 30, 50, 15] },
  {
    thrustG: 8,
    burnS: 0.7,
    drag: 0.004,
    descentMps: 5.2,
    tiltDeg: 12,
    spinDps: 140,
    estimate: [120, 20, 60, 15],
    pyroBlocked: true,
  },
  { thrustG: 9, burnS: 0.9, drag: 0.004, descentMps: 6, tiltDeg: 3, spinDps: 40, estimate: [110, 25, 55, 10] },
  { thrustG: 9, burnS: 0.85, drag: 0.004, descentMps: 6, tiltDeg: 6, spinDps: 75, estimate: [140, 42, 65, 20] },
  { thrustG: 10, burnS: 1, drag: 0.003, descentMps: 6.5, tiltDeg: 4, spinDps: 110, estimate: [200, 60, 90, 27] },
  { thrustG: 7, burnS: 1, drag: 0.004, descentMps: 6, tiltDeg: 9, spinDps: 55, estimate: [190, 30, 80, 15] },
  { thrustG: 9, burnS: 1.05, drag: 0.004, descentMps: 6, tiltDeg: 5, spinDps: 85, estimate: [180, 54, 75, 23] },
];

const columns =
  'counter;ms;state;power;pyro;ax_g;ay_g;az_g;gx_dps;gy_dps;gz_dps;temp_c;pressure_hpa;battery_v;altitude_m;vertical_velocity_mps;roll_deg;pitch_deg;estimated_apogee_drop_m;actual_apogee_drop_m;apogee_drop_error_m;health_bits;baro_rejected;yaw_deg;att_valid;tilt_deg;tilt_dir_deg;spin_deg;q_w;q_x;q_y;q_z';

const radians = degrees => (degrees * Math.PI) / 180;
const degrees = radians => (radians * 180) / Math.PI;
const wrap = angle => ((((angle + 180) % 360) + 360) % 360) - 180;

function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

const multiply = ([aw, ax, ay, az], [bw, bx, by, bz]) => [
  aw * bw - ax * bx - ay * by - az * bz,
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
];
const conjugate = ([w, x, y, z]) => [w, -x, -y, -z];
const rotate = (q, vector) => multiply(multiply(q, [0, ...vector]), conjugate(q)).slice(1);

// Body to world with z up. The nose of the rocket is the -x axis of the Nano.
function attitude(tiltDeg, directionDeg, spinDeg) {
  const tilt = radians(tiltDeg) / 2;
  const direction = radians(directionDeg);
  const spin = radians(spinDeg) / 2;
  const lean = [Math.cos(tilt), -Math.sin(direction) * Math.sin(tilt), Math.cos(direction) * Math.sin(tilt), 0];
  return multiply(multiply(lean, [Math.cos(spin), 0, 0, Math.sin(spin)]), [Math.SQRT1_2, 0, Math.SQRT1_2, 0]);
}

function simulate(flight, seed) {
  const noise = random(seed);
  const rows = [];
  let height = 0;
  let speed = 0;
  let state = 'idle';
  let apogee;
  let landedAt;
  let spin = 0;
  let tilt = 1;
  let previous = attitude(tilt, 120, 0);
  for (let step = 0; landedAt === undefined || step * STEP_S < landedAt + LANDED_S; step++) {
    const t = step * STEP_S - PAD_S;
    let specificForceG = 1;
    if (state === 'idle' && t >= 0) state = 'boost';
    if (state === 'boost' && t >= flight.burnS) state = 'coast';
    if (state === 'boost' || state === 'coast') {
      const thrust = state === 'boost' ? flight.thrustG * G : 0;
      const push = thrust - flight.drag * speed * Math.abs(speed);
      specificForceG = push / G;
      speed += (push * Math.cos(radians(tilt)) - G) * STEP_S;
      height += speed * STEP_S;
      spin += flight.spinDps * Math.min(1, t / flight.burnS) * STEP_S;
      tilt = 1 + (flight.tiltDeg - 1) * Math.min(1, t / 3);
      if (state === 'coast' && speed <= 0) {
        state = 'descent';
        apogee = { height, t };
      }
    } else if (state === 'descent') {
      const target = -flight.descentMps;
      const change = (target - speed) * Math.min(1, STEP_S / 0.6);
      speed += change;
      height += speed * STEP_S;
      specificForceG = 1 + change / STEP_S / G;
      const since = t - apogee.t;
      tilt = flight.tiltDeg + 14 * Math.min(1, since) * (1 + Math.sin(since * 2.4));
      spin += 25 * Math.sin(since * 0.7) * STEP_S;
      if (height <= 0) {
        state = 'landed';
        landedAt = step * STEP_S;
        height = 0;
        speed = 0;
      }
    } else if (state === 'landed') {
      tilt += (88 - tilt) * 0.03;
    }

    const orientation = attitude(tilt, 120, spin);
    const turn = multiply(conjugate(previous), orientation);
    const gyro = turn.slice(1).map(part => degrees((2 * part * Math.sign(turn[0])) / STEP_S) + noise() * 0.6);
    previous = orientation;
    if (step % STEPS_PER_ROW) continue;

    const powered = state === 'boost' || state === 'coast';
    const force = powered ? [-specificForceG, 0, 0] : rotate(conjugate(orientation), [0, 0, specificForceG]);
    const accel = force.map(value => value + noise() * (state === 'boost' ? 0.12 : 0.012));
    const altitude = LAUNCH_ALTITUDE_M + height + noise() * 0.06;
    const drop = apogee ? Math.max(0, apogee.height - height) : 0;
    const pyro = !flight.pyroBlocked && apogee !== undefined && t - apogee.t < PYRO_PULSE_S;
    rows.push({ t, state, altitude, speed, accel, gyro, orientation, tilt, spin, drop, pyro });
  }
  return { rows, apogee };
}

function logFile(flight, number) {
  const { rows, apogee } = simulate(flight, number);
  const bootMs = 60000 + number * 7000;
  const estimatedDrop = 1.1;
  const peak = Math.max(...rows.map(row => row.altitude));
  const top = Math.max(...rows.map(row => row.speed));
  const acceleration = Math.max(...rows.map(row => Math.hypot(...row.accel)));
  const [height, heightMargin, speed, speedMargin] = flight.estimate ?? [];
  const summary = {
    MAX_ALTITUDE_M: peak.toFixed(2),
    MAX_SPEED_MPS: top.toFixed(2),
    MAX_ACCEL_G: acceleration.toFixed(2),
    MAX_BATTERY_V: '4.14',
    MIN_BATTERY_V: '4.02',
    LOW_BATTERY: 'NO',
    DETECTED_APOGEE_M: (LAUNCH_ALTITUDE_M + apogee.height).toFixed(2),
    DETECTED_APOGEE_MS: Math.round(bootMs + (PAD_S + apogee.t) * 1000),
    BARO_CLIMB_M: (peak - LAUNCH_ALTITUDE_M).toFixed(2),
    APOGEE_TRIGGER: 'velocity',
    LAUNCH_ALTITUDE_M: LAUNCH_ALTITUDE_M.toFixed(2),
    MIN_PYRO_FIRE_HEIGHT_M: '20.0',
    PYRO_BLOCKED_REASON: flight.pyroBlocked ? 'baro_unreliable' : 'none',
    SAMPLE_GAPS: 0,
    FAST_IMU_GAPS: 0,
    FAST_IMU_READ_FAILS: 0,
    ATTITUDE: 'valid',
    LANDING_TRIGGER: 'imu_baro',
    BARO_REJECTED_SAMPLES: 0,
    BARO_SEALED: flight.pyroBlocked ? 'YES (6.1 hPa/K on the pad)' : 'NO',
    PYRO_AT_APOGEE_ENABLED: 'TRUE',
    RAM_DROPPED_SAMPLES: 0,
    ...(flight.estimate && {
      ROCKET_NAME: 'Kestrel',
      APOGEE_PYRO_DELAY_S: '0.0',
      INERTIAL: 'trusted',
      INERTIAL_PEAK_CLIMB_MPS: (top * 1.03).toFixed(2),
      ESTIMATED_HEIGHT_M: height.toFixed(2),
      HEIGHT_MARGIN_M: heightMargin.toFixed(2),
      ESTIMATED_SPEED_MPS: speed.toFixed(2),
      SPEED_MARGIN_MPS: speedMargin.toFixed(2),
    }),
  };
  const lines = rows.map((row, index) => {
    const [ax, ay, az] = row.accel;
    const pressure = SEA_LEVEL_HPA * (1 - row.altitude / 44330) ** 5.255;
    return [
      index + 1,
      Math.round(bootMs + (row.t + PAD_S) * 1000),
      row.state,
      '1S LiPo',
      row.pyro ? 1 : 0,
      ...row.accel.map(value => value.toFixed(3)),
      ...row.gyro.map(value => value.toFixed(2)),
      (18.5 - row.altitude * 0.0065).toFixed(1),
      pressure.toFixed(2),
      (4.14 - (0.12 * index) / rows.length).toFixed(2),
      row.altitude.toFixed(2),
      row.speed.toFixed(2),
      degrees(Math.atan2(ay, az)).toFixed(1),
      degrees(Math.atan2(-ax, Math.hypot(ay, az))).toFixed(1),
      estimatedDrop.toFixed(2),
      row.drop.toFixed(2),
      (row.drop - estimatedDrop).toFixed(2),
      255,
      0,
      wrap(row.spin).toFixed(1),
      1,
      row.tilt.toFixed(1),
      '120.0',
      row.spin.toFixed(1),
      ...row.orientation.map(value => value.toFixed(4)),
    ].join(';');
  });
  const header = [
    'AstroNav Nano Flight Log',
    `Flight Number: ${number}`,
    'Boot Time Ms: 0',
    `Samples: ${rows.length}`,
    ...Object.entries(summary).map(([key, value]) => `${key}=${value}`),
  ].map(line => `# ${line}`);
  return { text: [...header, columns, ...lines, ''].join('\n'), peak, top };
}

function settingsFile(logs) {
  const last = logs.at(-1);
  const checks = 'CORE_TICK HEAP SPI IMU_WHOAMI IMU_CONFIG IMU_STREAM BARO FLASH_FS USB_STORAGE VIN'.split(' ');
  return `; Generated by scripts/mock-nano.mjs
[files]
SETTINGS_FILE = Settings.ini
HOWTO_FILE = Howto.txt
WEBSITE_FILE = Website.url
LOG_DIRECTORY = /logs
LOG_PATTERN = Flight_*.csv

[settings]
ROCKET_NAME = Kestrel
ESTIMATED_HEIGHT_M = 200
HEIGHT_MARGIN_M = 60
ESTIMATED_SPEED_MPS = 80
SPEED_MARGIN_MPS = 24
LAUNCH_THRESHOLD_G = 2.0
FIRE_PYRO_APOGEE = TRUE
APOGEE_PYRO_DELAY_S = 0.0
MIN_PYRO_FIRE_HEIGHT_M = 20.0
LED_BRIGHTNESS_PCT = 40
LED_MODE = BOTH

[profile]
MAGIC = 50455246
VERSION = AstroNav-Nano-1.3.0
CURRENT_FIRMWARE_VERSION = 1.3.0
SERIAL_NUMBER = AN-MOCK00001
FLASH_STAMP = 01-12-2026 12:00:00
FLIGHT_COUNT = ${logs.length}
LOG_COUNT = ${logs.length}
MAX_FLIGHT_ALTITUDE_M = ${Math.max(...logs.map(log => log.peak)).toFixed(1)}
MAX_FLIGHT_SPEED_MPS = ${Math.max(...logs.map(log => log.top)).toFixed(1)}
LAST_FLIGHT_ALTITUDE_M = ${last.peak.toFixed(1)}
LAST_FLIGHT_SPEED_MPS = ${last.top.toFixed(1)}
CHECKSUM = 5611F5A8

[debug]
FAULT_REASON = none
RUNTIME_MODE = usb-storage
STATE = storage
POWER_MODE = USB
VIN_VOLTAGE = 5.04
HEALTH_BITS = 0
HEALTHY = TRUE
${checks.map(check => `${check}_OK = TRUE`).join('\n')}
WARNING = FALSE
CRITICAL = FALSE
`;
}

export function mockNano() {
  const logs = flights.map((flight, index) => logFile(flight, index + 1));
  return {
    'Settings.ini': settingsFile(logs),
    'Howto.txt': 'Generated mock of an AstroNav Nano drive for development.\n',
    'Website.url': '[InternetShortcut]\nURL=https://astronav.example/\n',
    ...Object.fromEntries(
      logs.map((log, index) => [`logs/Flight_${String(index + 1).padStart(8, '0')}.csv`, log.text]),
    ),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = process.argv[2] && resolve(process.argv[2]);
  if (!target || existsSync(target)) {
    console.error(target ? `${target} already exists` : 'Usage: npm run mock-nano -- <new-directory>');
    process.exit(1);
  }
  mkdirSync(join(target, 'logs'), { recursive: true });
  for (const [name, text] of Object.entries(mockNano())) writeFileSync(join(target, name), text);
  console.log(`Wrote a mock Nano with ${flights.length} flights to ${target}`);
}
