use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditableSettings {
    pub estimated_height_m: Option<f64>,
    pub height_margin_m: Option<f64>,
    pub estimated_speed_mps: Option<f64>,
    pub speed_margin_mps: Option<f64>,
    pub launch_threshold_g: Option<f64>,
    pub fire_pyro_apogee: Option<bool>,
    /// Absent from Settings.ini on firmware that predates the setting.
    #[serde(default)]
    pub min_pyro_fire_height_m: Option<f64>,
    /// Status LED brightness in percent, 1 to 100 (Nano firmware v1.2.9 and later).
    #[serde(default)]
    pub led_brightness_pct: Option<f64>,
    /// Which status LEDs are used: BOTH, LED1, LED2 or OFF (Nano firmware v1.2.9 and later).
    #[serde(default)]
    pub led_mode: Option<String>,
    /// Seconds from apogee to the pyro, 0 to 10 (Nano firmware v1.2.9 and later).
    #[serde(default)]
    pub apogee_pyro_delay_s: Option<f64>,
    /// Rocket name written in every flight log; empty for none (Nano firmware v1.2.9 and later).
    #[serde(default)]
    pub rocket_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DeviceProfile {
    pub serial_number: Option<String>,
    pub flash_stamp: Option<String>,
    pub last_flash_stamp: Option<String>,
    pub flight_count: Option<u64>,
    pub log_count: Option<u64>,
    pub max_flight_altitude_m: Option<f64>,
    pub max_flight_speed_mps: Option<f64>,
    pub last_flight_altitude_m: Option<f64>,
    pub last_flight_speed_mps: Option<f64>,
    pub version: Option<String>,
    pub current_firmware_version: Option<String>,
    pub checksum: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDebug {
    pub fault_reason: Option<String>,
    pub runtime_mode: Option<String>,
    pub state: Option<String>,
    pub power_mode: Option<String>,
    pub vin_voltage: Option<f64>,
    pub health_bits: Option<u8>,
    pub healthy: Option<bool>,
    pub warning: Option<bool>,
    pub critical: Option<bool>,
    pub checks: Vec<HealthCheck>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthCheck {
    pub name: String,
    pub value: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub connection_id: String,
    pub model: String,
    pub mount_label: String,
    pub profile: DeviceProfile,
    pub debug: DeviceDebug,
    pub health: HealthStatus,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HealthStatus {
    Healthy,
    Warning,
    Critical,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDocument {
    pub settings: EditableSettings,
    pub profile: DeviceProfile,
    pub debug: DeviceDebug,
    pub revision: String,
    /// Optional settings the connected firmware does not write, as camelCase field names.
    pub missing_settings: Vec<String>,
    /// Status LEDs fitted on the board ([otp] BOARD_STATUS_LEDS), None for older firmware.
    #[serde(default)]
    pub status_led_count: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySample {
    pub counter: Option<u64>,
    pub timestamp_ms: u64,
    pub state: Option<String>,
    pub power_mode: Option<String>,
    pub acceleration_g: Option<[f64; 3]>,
    pub gyro_dps: Option<[f64; 3]>,
    pub temperature_c: Option<f64>,
    pub pressure_hpa: Option<f64>,
    pub altitude_m: Option<f64>,
    pub vertical_velocity_mps: Option<f64>,
    pub roll_deg: Option<f64>,
    pub pitch_deg: Option<f64>,
    /// Turn about the board Z axis since launch, from the gyro; only in logs from newer firmware.
    pub yaw_deg: Option<f64>,
    pub estimated_apogee_drop_m: Option<f64>,
    pub actual_apogee_drop_m: Option<f64>,
    pub apogee_drop_error_m: Option<f64>,
    pub health_bits: Option<u8>,
    pub pyro_fired: Option<bool>,
    /// The 200 Hz gyro attitude, in logs from firmware v1.2.9 and newer. `attitude_valid` is
    /// false once the gyro clipped or the attitude was never levelled; the angles are then unreliable.
    #[serde(default)]
    pub attitude_valid: Option<bool>,
    /// Angle between the nose and straight up, 0 to 180 degrees.
    #[serde(default)]
    pub tilt_deg: Option<f64>,
    /// Direction the nose leans to, 0 to 360 degrees in the pad frame (not a compass bearing).
    #[serde(default)]
    pub tilt_direction_deg: Option<f64>,
    /// Roll about the long axis since launch, -180 to 180 degrees.
    #[serde(default)]
    pub spin_deg: Option<f64>,
    /// Board-to-world quaternion [w, x, y, z]; world Z points up, board X is the long axis.
    #[serde(default)]
    pub attitude_quaternion: Option<[f64; 4]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataWarning {
    pub code: String,
    pub message: String,
    pub row: Option<u64>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateTransition {
    pub timestamp_ms: u64,
    pub state: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FlightAnalysis {
    pub start_timestamp_ms: u64,
    pub end_timestamp_ms: u64,
    pub duration_ms: u64,
    pub sample_count: u64,
    pub maximum_altitude_m: Option<f64>,
    pub minimum_altitude_m: Option<f64>,
    pub maximum_upward_velocity_mps: Option<f64>,
    pub maximum_downward_velocity_mps: Option<f64>,
    pub maximum_acceleration_g: Option<f64>,
    pub minimum_temperature_c: Option<f64>,
    pub maximum_temperature_c: Option<f64>,
    pub state_transitions: Vec<StateTransition>,
    pub first_boost_timestamp_ms: Option<u64>,
    pub first_coast_timestamp_ms: Option<u64>,
    pub first_pyro_timestamp_ms: Option<u64>,
    pub landing_timestamp_ms: Option<u64>,
    pub health_observations: Vec<u8>,
    pub warnings: Vec<DataWarning>,
    /// The flight-estimate settings the flight used, from the log header. Older logs have none.
    #[serde(default)]
    pub flight_settings: Option<FlightSettings>,
    #[serde(default)]
    pub launch_altitude_m: Option<f64>,
    /// Every `# KEY=value` summary line the device wrote. A long flight's final values come
    /// from the `# FINAL_KEY=value` lines at the end of the file and replace the header ones.
    #[serde(default)]
    pub log_summary: std::collections::BTreeMap<String, String>,
    /// Altitude at evenly spaced times, for a small preview. Empty when the log has no altitude.
    #[serde(default)]
    pub altitude_curve: Vec<f64>,
    #[serde(default)]
    pub summary: FlightSummary,
}
/// The results of one flight, small enough to list for every flight. A value the log cannot tell is None.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightSummary {
    /// Highest point above the launch point.
    pub apogee_m: Option<f64>,
    pub flight_time_ms: Option<u64>,
    pub flight_settings: Option<FlightSettings>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightSettings {
    pub estimated_height_m: f64,
    pub height_margin_m: f64,
    pub estimated_speed_mps: f64,
    pub speed_margin_mps: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightData {
    pub samples: Vec<TelemetrySample>,
    pub analysis: FlightAnalysis,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightReference {
    pub id: String,
    pub source_filename: String,
    pub device_serial: Option<String>,
    pub analysis: Option<FlightAnalysis>,
    pub error: Option<crate::error::ErrorPayload>,
    /// The library copy of this log. None when it was never imported.
    pub library_flight_id: Option<String>,
    /// SHA-256 of the log file, used to match library imports. Not sent to the frontend.
    #[serde(skip)]
    pub content_hash: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryMetadata {
    pub schema_version: u32,
    pub flight_id: String,
    pub device_type: String,
    pub device_serial: Option<String>,
    pub source_filename: String,
    pub imported_at: String,
    pub duration_ms: u64,
    pub sample_count: u64,
    pub maximum_altitude_m: Option<f64>,
    pub maximum_velocity_mps: Option<f64>,
    pub warnings: Vec<DataWarning>,
    pub content_hash: String,
    /// See `FlightAnalysis::altitude_curve`. None in metadata from before the field existed.
    #[serde(default)]
    pub altitude_curve: Option<Vec<f64>>,
    /// None in metadata from before the field existed.
    #[serde(default)]
    pub summary: Option<FlightSummary>,
    /// A flight by YoupSpace that comes with the app, so not a flight of the user.
    #[serde(default)]
    pub example: bool,
}
