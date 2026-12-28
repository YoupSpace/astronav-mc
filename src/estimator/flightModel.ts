/** A rough vertical flight model that turns rocket and motor data into the Nano's flight-estimation settings. */

const G = 9.81;
const STEP_S = 0.01;
const MAX_TIME_S = 300;
// Typical black-powder specific impulse, used when the propellant weight is unknown.
const DEFAULT_ISP_S = 90;
const DEFAULT_DIAMETER_MM = 25;
// Typical hobby motor burns, simulated when the average thrust is unknown.
const UNKNOWN_THRUST_BURN_TIMES_S = [0.5, 2];
const DRAG_FACTORS = [0.75, 1, 1.25];
const IMPULSE_FACTORS = [0.95, 1, 1.05];
const MARGIN_FRACTION = 0.3;
const MAX_MARGIN = 1000;
const MIN_THRUST_TO_WEIGHT = 5;
const SPEED_OF_SOUND_MPS = 340;
export const LOW_FLIGHT_M = 10;
const MAX_DEFAULT_PROPELLANT_FRACTION = 0.5;
// Settings.ini limits enforced by the Nano firmware.
export const FIRMWARE_MAX_HEIGHT_M = 100000;
export const FIRMWARE_MAX_SPEED_MPS = 3000;

export type DragProfile = 'sleek' | 'normal' | 'draggy';
export const dragCoefficients: Record<DragProfile, number> = { sleek: 0.45, normal: 0.6, draggy: 0.8 };

export type EstimatorInputs = {
  liftoffMassG: number;
  totalImpulseNs: number;
  averageThrustN?: number;
  diameterMm?: number;
  propellantMassG?: number;
  drag?: DragProfile;
};
export type FlightParams = {
  liftoffMassKg: number;
  propellantMassKg: number;
  averageThrustN: number;
  burnTimeS: number;
  diameterM: number;
  dragCoefficient: number;
};
export type FlightResult = { liftsOff: boolean; apogeeM: number; maxSpeedMps: number; burnTimeS: number };
export type EstimatedSettings = {
  estimatedHeightM: number;
  heightMarginM: number;
  estimatedSpeedMps: number;
  speedMarginMps: number;
};
export type Estimate =
  | { liftsOff: false; warnings: string[] }
  | {
      liftsOff: true;
      applicable: boolean;
      settings: EstimatedSettings;
      apogeeLowM: number;
      apogeeHighM: number;
      burnTimeS?: number;
      thrustToWeight?: number;
      warnings: string[];
    };

const warningText = {
  weakMotor: 'The motor may be too weak to leave the launch rod safely.',
  lowFlight: 'Very low flight — check the weight and impulse.',
  supersonic: 'Near or above the speed of sound. This simple estimate is less accurate.',
  noLiftoff: 'The motor is not strong enough to lift this rocket.',
  motorMissing: 'Check that the liftoff weight includes the motor.',
  beyondLimits: 'These values are beyond what the flight computer accepts. Check the weight and impulse.',
} as const;

/** Integrates one flight from the pad to apogee with constant thrust, linear propellant burn and altitude-dependent drag. */
export function simulateFlight({
  liftoffMassKg,
  propellantMassKg,
  averageThrustN,
  burnTimeS,
  diameterM,
  dragCoefficient,
}: FlightParams): FlightResult {
  const dragArea = dragCoefficient * Math.PI * (diameterM / 2) ** 2;
  let height = 0;
  let speed = 0;
  let maxSpeed = 0;
  let apogee = 0;
  let leftPad = false;
  for (let t = 0; t < MAX_TIME_S; t += STEP_S) {
    // Only the burning part of the step gets thrust, so very short burns do not gain impulse.
    const thrustShare = Math.max(0, Math.min(STEP_S, burnTimeS - t)) / STEP_S;
    const mass = liftoffMassKg - (propellantMassKg * Math.min(t, burnTimeS)) / burnTimeS;
    const airDensity = 1.225 * Math.exp(-height / 8500);
    // Drag can stop the rocket within a step but never reverse it; without this cap a large body makes the steps blow up.
    const dragDeceleration =
      Math.min((0.5 * airDensity * speed * speed * dragArea) / mass, Math.abs(speed) / STEP_S) * Math.sign(speed);
    const acceleration = (averageThrustN * thrustShare) / mass - dragDeceleration - G;
    if (!leftPad && acceleration <= 0) {
      if (t >= burnTimeS) return { liftsOff: false, apogeeM: 0, maxSpeedMps: 0, burnTimeS };
      continue;
    }
    leftPad = true;
    speed += acceleration * STEP_S;
    height += speed * STEP_S;
    maxSpeed = Math.max(maxSpeed, speed);
    apogee = Math.max(apogee, height);
    if (t > burnTimeS && speed <= 0) break;
  }
  return { liftsOff: true, apogeeM: apogee, maxSpeedMps: maxSpeed, burnTimeS };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

export const margin = (value: number) => Math.min(MAX_MARGIN, Math.ceil(value * MARGIN_FRACTION));

/** Runs the flight over a spread of drag, impulse and burn cases and derives the four settings with 30% margins. */
export function estimateSettings({
  liftoffMassG,
  totalImpulseNs,
  averageThrustN,
  diameterMm,
  propellantMassG,
  drag = 'normal',
}: EstimatorInputs): Estimate {
  const liftoffMassKg = liftoffMassG / 1000;
  // A default propellant weight above half the rocket usually means it was weighed without the motor;
  // capping it keeps the simulated mass positive.
  const defaultPropellantKg = totalImpulseNs / (DEFAULT_ISP_S * G);
  const propellantCapped =
    propellantMassG === undefined && defaultPropellantKg > liftoffMassKg * MAX_DEFAULT_PROPELLANT_FRACTION;
  const propellantMassKg =
    propellantMassG !== undefined
      ? propellantMassG / 1000
      : Math.min(defaultPropellantKg, liftoffMassKg * MAX_DEFAULT_PROPELLANT_FRACTION);
  const diameterM = (diameterMm ?? DEFAULT_DIAMETER_MM) / 1000;
  const flights: FlightResult[] = [];
  for (const dragFactor of DRAG_FACTORS) {
    for (const impulseFactor of IMPULSE_FACTORS) {
      const impulse = totalImpulseNs * impulseFactor;
      const burns =
        averageThrustN !== undefined
          ? [{ thrust: averageThrustN, burnTime: impulse / averageThrustN }]
          : UNKNOWN_THRUST_BURN_TIMES_S.map(burnTime => ({ thrust: impulse / burnTime, burnTime }));
      for (const { thrust, burnTime } of burns) {
        flights.push(
          simulateFlight({
            liftoffMassKg,
            propellantMassKg,
            averageThrustN: thrust,
            burnTimeS: burnTime,
            diameterM,
            dragCoefficient: dragCoefficients[drag] * dragFactor,
          }),
        );
      }
    }
  }
  const flown = flights.filter(flight => flight.liftsOff);
  if (flown.length === 0) return { liftsOff: false, warnings: [warningText.noLiftoff] };

  const estimatedHeightM = Math.round(median(flown.map(flight => flight.apogeeM)));
  // The highest case, so the firmware's glitch filter never rejects a real reading.
  const estimatedSpeedMps = Math.ceil(Math.max(...flown.map(flight => flight.maxSpeedMps)));
  const settings = {
    estimatedHeightM,
    heightMarginM: margin(estimatedHeightM),
    estimatedSpeedMps,
    speedMarginMps: margin(estimatedSpeedMps),
  };
  const thrustToWeight = averageThrustN !== undefined ? averageThrustN / (liftoffMassKg * G) : undefined;

  const warnings: string[] = [];
  if (thrustToWeight !== undefined && thrustToWeight < MIN_THRUST_TO_WEIGHT) warnings.push(warningText.weakMotor);
  if (estimatedHeightM < LOW_FLIGHT_M) warnings.push(warningText.lowFlight);
  if (estimatedSpeedMps > SPEED_OF_SOUND_MPS) warnings.push(warningText.supersonic);
  if (propellantCapped) warnings.push(warningText.motorMissing);
  // The firmware rejects larger values and falls back to its defaults.
  const applicable =
    Object.values(settings).every(Number.isFinite) &&
    estimatedHeightM <= FIRMWARE_MAX_HEIGHT_M &&
    estimatedSpeedMps <= FIRMWARE_MAX_SPEED_MPS;
  if (!applicable) warnings.push(warningText.beyondLimits);

  return {
    liftsOff: true,
    applicable,
    settings,
    apogeeLowM: Math.max(0, estimatedHeightM - settings.heightMarginM),
    apogeeHighM: estimatedHeightM + settings.heightMarginM,
    burnTimeS: averageThrustN !== undefined ? totalImpulseNs / averageThrustN : undefined,
    thrustToWeight,
    warnings,
  };
}
