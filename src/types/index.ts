export type HealthStatus = 'healthy' | 'warning' | 'critical' | 'unknown';
export interface AppError {
  code: string;
  message: string;
  retryable: boolean;
  details?: string;
}
export interface Profile {
  serialNumber?: string | null;
  flashStamp?: string | null;
  lastFlashStamp?: string | null;
  flightCount?: number | null;
  logCount?: number | null;
  maxFlightAltitudeM?: number | null;
  maxFlightSpeedMps?: number | null;
  lastFlightAltitudeM?: number | null;
  lastFlightSpeedMps?: number | null;
  version?: string | null;
  currentFirmwareVersion?: string | null;
  checksum?: string | null;
}
export interface DebugInfo {
  faultReason?: string | null;
  runtimeMode?: string | null;
  state?: string | null;
  powerMode?: string | null;
  vinVoltage?: number | null;
  healthBits?: number | null;
  healthy?: boolean | null;
  warning?: boolean | null;
  critical?: boolean | null;
  checks: { name: string; value?: boolean | null }[];
}
export interface DeviceInfo {
  connectionId: string;
  model: string;
  mountLabel: string;
  profile: Profile;
  debug: DebugInfo;
  health: HealthStatus;
}
export interface Settings {
  estimatedHeightM: number | null;
  heightMarginM: number | null;
  estimatedSpeedMps: number | null;
  speedMarginMps: number | null;
  launchThresholdG: number | null;
  firePyroApogee: boolean | null;
  minPyroFireHeightM?: number | null;
  ledBrightnessPct?: number | null;
  ledMode?: string | null;
  apogeePyroDelayS?: number | null;
  rocketName?: string | null;
}
export interface SettingsDocument {
  settings: Settings;
  profile: Profile;
  debug: DebugInfo;
  revision: string;
  missingSettings?: string[];
  statusLedCount?: number | null;
}
export interface Warning {
  code: string;
  message: string;
  row?: number;
}
export interface Transition {
  timestampMs: number;
  state: string;
}
export interface Analysis {
  startTimestampMs: number;
  endTimestampMs: number;
  durationMs: number;
  sampleCount: number;
  maximumAltitudeM?: number;
  minimumAltitudeM?: number;
  maximumUpwardVelocityMps?: number;
  maximumDownwardVelocityMps?: number;
  maximumAccelerationG?: number;
  minimumTemperatureC?: number;
  maximumTemperatureC?: number;
  stateTransitions: Transition[];
  firstBoostTimestampMs?: number;
  firstCoastTimestampMs?: number;
  firstPyroTimestampMs?: number;
  landingTimestampMs?: number;
  healthObservations: number[];
  warnings: Warning[];
  flightSettings?: FlightSettings | null;
  launchAltitudeM?: number | null;
  logSummary?: Record<string, string>;
  /** Altitude at evenly spaced times, for the preview in Flights. */
  altitudeCurve?: number[];
  summary?: FlightSummary;
}
/** The results of one flight, small enough to list for every flight. */
export interface FlightSummary {
  /** Highest point above the launch point. */
  apogeeM?: number | null;
  flightTimeMs?: number | null;
  flightSettings?: FlightSettings | null;
}
export interface FlightSettings {
  estimatedHeightM: number;
  heightMarginM: number;
  estimatedSpeedMps: number;
  speedMarginMps: number;
}
export interface Sample {
  counter?: number;
  timestampMs: number;
  state?: string;
  powerMode?: string;
  accelerationG?: [number, number, number];
  gyroDps?: [number, number, number];
  temperatureC?: number;
  pressureHpa?: number;
  altitudeM?: number;
  verticalVelocityMps?: number;
  rollDeg?: number;
  pitchDeg?: number;
  yawDeg?: number;
  estimatedApogeeDropM?: number;
  actualApogeeDropM?: number;
  apogeeDropErrorM?: number;
  healthBits?: number;
  pyroFired?: boolean;
  attitudeValid?: boolean;
  tiltDeg?: number;
  tiltDirectionDeg?: number;
  spinDeg?: number;
  attitudeQuaternion?: [number, number, number, number];
  /** Set by Mission Control when it rebuilt the attitude from the 20 Hz gyro of an older log. */ attitudeReconstructed?: boolean;
}
export interface FlightData {
  samples: Sample[];
  analysis: Analysis;
}
export interface OverlaySettings {
  layout: 'card' | 'center' | 'space' | 'side';
  rocketName: string;
  showAltitude: boolean;
  showVelocity: boolean;
  showState: boolean;
  showAcceleration: boolean;
  showApogee: boolean;
  showTemperature: boolean;
  showPressure: boolean;
  showAttitude: boolean;
  showRoll: boolean;
  showPitch: boolean;
  showYaw: boolean;
  accent: string;
  backgroundTransparency: number;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** Display units for the value rows; metric when absent. */ units?: 'metric' | 'imperial';
}
export interface ExportProgress {
  phase: 'starting' | 'encoding' | 'complete';
  percent: number;
}
export interface OverlayVideoInfo {
  width: number;
  height: number;
  duration: number;
}
export interface OverlaySegment {
  frame: number;
  duration: number;
}
export interface DeviceFlight {
  id: string;
  sourceFilename: string;
  deviceSerial?: string;
  analysis?: Analysis;
  error?: AppError;
  /** The library copy of this log, when it was imported. */
  libraryFlightId?: string | null;
}
export interface LibraryFlight {
  schemaVersion: number;
  flightId: string;
  deviceType: string;
  deviceSerial?: string;
  sourceFilename: string;
  importedAt: string;
  durationMs: number;
  sampleCount: number;
  maximumAltitudeM?: number;
  maximumVelocityMps?: number;
  warnings: Warning[];
  contentHash: string;
  altitudeCurve?: number[] | null;
  summary?: FlightSummary | null;
  /** A flight by YoupSpace that comes with the app, so not a flight of the user. */
  example?: boolean;
}

export interface UpdateInfo {
  version: string;
  notes?: string | null;
}
export interface UpdateProgress {
  downloaded: number;
  total?: number | null;
}
