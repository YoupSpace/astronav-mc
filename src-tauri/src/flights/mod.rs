use crate::{
    domain::*,
    error::{AppError, Result},
};
use csv::{ByteRecord, ReaderBuilder};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs::File,
    path::Path,
};
pub const MAX_BYTES: u64 = 128 * 1024 * 1024;
pub const MAX_ROWS: usize = 1_000_000;
pub fn parse(path: &Path) -> Result<FlightData> {
    let meta = std::fs::metadata(path).map_err(|e| AppError::read(path, e))?;
    if meta.len() > MAX_BYTES {
        return Err(AppError::InvalidCsv(format!(
            "file exceeds {MAX_BYTES} byte limit"
        )));
    }
    let f = File::open(path).map_err(|e| AppError::read(path, e))?;
    parse_reader(f)
}
pub fn parse_reader<R: std::io::Read>(mut r: R) -> Result<FlightData> {
    let mut bytes = Vec::new();
    r.read_to_end(&mut bytes)
        .map_err(|e| AppError::InvalidCsv(format!("could not read log data: {e}")))?;
    let mut csv = ReaderBuilder::new()
        .delimiter(detect_delimiter(&bytes))
        .comment(Some(b'#'))
        .flexible(true)
        .from_reader(&bytes[..]);
    let headers = csv
        .byte_headers()
        .map_err(|e| AppError::InvalidCsv(format!("missing or invalid header: {e}")))?
        .clone();
    if headers.is_empty() {
        return Err(AppError::UnsupportedLogFormat("missing header".into()));
    }
    let mut map = std::collections::HashMap::new();
    for (i, h) in headers.iter().enumerate() {
        if let Ok(s) = std::str::from_utf8(h) {
            map.insert(s, i);
        }
    }
    if !map.contains_key("ms") {
        return Err(AppError::UnsupportedLogFormat(
            "required ms column is missing".into(),
        ));
    }
    let mut samples = Vec::new();
    let mut warnings = Vec::new();
    let mut previous = None;
    let mut out_of_order = false;
    for (index, result) in csv.byte_records().enumerate() {
        let row = (index + 2) as u64;
        if index >= MAX_ROWS {
            return Err(AppError::InvalidCsv(format!(
                "row count exceeds {MAX_ROWS}"
            )));
        }
        let record = match result {
            Ok(v) => v,
            Err(e) => {
                warnings.push(warn(
                    "MALFORMED_ROW",
                    format!("Malformed CSV row: {e}"),
                    row,
                ));
                continue;
            }
        };
        let ms = match parse_u64(&record, &map, "ms") {
            Some(v) => v,
            None => {
                warnings.push(warn(
                    "INVALID_TIMING",
                    "Row has no recoverable timestamp".into(),
                    row,
                ));
                continue;
            }
        };
        if let Some(p) = previous {
            if ms == p {
                warnings.push(warn(
                    "DUPLICATE_TIMESTAMP",
                    format!("Timestamp {ms} is duplicated"),
                    row,
                ))
            } else if ms < p {
                out_of_order = true;
                warnings.push(warn(
                    "DECREASING_TIMESTAMP",
                    format!("Timestamp {ms} follows {p}"),
                    row,
                ))
            }
        }
        previous = Some(ms);
        let triple = |a, b, c| match (
            parse_f64(&record, &map, a),
            parse_f64(&record, &map, b),
            parse_f64(&record, &map, c),
        ) {
            (Some(x), Some(y), Some(z)) => Some([x, y, z]),
            _ => None,
        };
        samples.push(TelemetrySample {
            counter: parse_u64(&record, &map, "counter"),
            timestamp_ms: ms,
            state: text(&record, &map, "state"),
            power_mode: text(&record, &map, "power"),
            acceleration_g: triple("ax_g", "ay_g", "az_g"),
            gyro_dps: triple("gx_dps", "gy_dps", "gz_dps"),
            temperature_c: parse_f64(&record, &map, "temp_c"),
            pressure_hpa: parse_f64(&record, &map, "pressure_hpa"),
            altitude_m: parse_f64(&record, &map, "altitude_m"),
            vertical_velocity_mps: parse_f64(&record, &map, "vertical_velocity_mps"),
            roll_deg: parse_f64(&record, &map, "roll_deg"),
            pitch_deg: parse_f64(&record, &map, "pitch_deg"),
            yaw_deg: parse_f64(&record, &map, "yaw_deg"),
            estimated_apogee_drop_m: parse_f64(&record, &map, "estimated_apogee_drop_m"),
            actual_apogee_drop_m: parse_f64(&record, &map, "actual_apogee_drop_m"),
            apogee_drop_error_m: parse_f64(&record, &map, "apogee_drop_error_m"),
            health_bits: parse_u64(&record, &map, "health_bits").and_then(|v| u8::try_from(v).ok()),
            pyro_fired: parse_bool(&record, &map, "pyro"),
            attitude_valid: parse_bool(&record, &map, "att_valid"),
            tilt_deg: parse_f64(&record, &map, "tilt_deg"),
            tilt_direction_deg: parse_f64(&record, &map, "tilt_dir_deg"),
            spin_deg: parse_f64(&record, &map, "spin_deg"),
            attitude_quaternion: quaternion(&record, &map),
        });
    }
    if samples.is_empty() {
        return Err(AppError::InvalidCsv(
            "no rows with valid timing data".into(),
        ));
    }
    if out_of_order {
        samples.sort_by_key(|s| s.timestamp_ms)
    }
    let mut analysis = analyze(&samples, warnings);
    let header = header_values(&bytes);
    analysis.launch_altitude_m = header_number(&header, "LAUNCH_ALTITUDE_M");
    analysis.flight_settings = flight_settings(&header);
    analysis.log_summary = log_summary(&bytes, header);
    analysis.summary = summarize(&samples, &analysis);
    Ok(FlightData { samples, analysis })
}
fn summarize(samples: &[TelemetrySample], analysis: &FlightAnalysis) -> FlightSummary {
    let launch = analysis.first_boost_timestamp_ms;
    let landing = analysis.landing_timestamp_ms;
    // Below 1 m the barometer did not see the flight; `baroBlind` in the frontend uses the same limit.
    let blind = analysis
        .log_summary
        .get("BARO_CLIMB_M")
        .and_then(|v| v.parse::<f64>().ok())
        .is_some_and(|climb| climb < 1.);
    let flown = samples
        .iter()
        .filter(|s| launch.is_some_and(|t| s.timestamp_ms >= t))
        .filter(|s| landing.is_none_or(|t| s.timestamp_ms <= t));
    let altitudes = flown.clone().filter_map(|s| s.altitude_m);
    let pad = analysis
        .launch_altitude_m
        .or_else(|| altitudes.clone().next());
    let peak = altitudes
        .reduce(f64::max)
        .filter(|_| landing.is_some() || climb_ended(flown));
    FlightSummary {
        apogee_m: pad
            .zip(peak)
            .filter(|_| !blind)
            .map(|(pad, peak)| peak - pad),
        flight_time_ms: launch
            .zip(landing)
            .map(|(launch, landing)| landing.saturating_sub(launch)),
        flight_settings: analysis.flight_settings.clone(),
    }
}
// A log that stops in the climb has a highest row, but no apogee. `climbEnded` in the frontend uses the same rule.
fn climb_ended<'a>(flown: impl Iterator<Item = &'a TelemetrySample>) -> bool {
    const CLEAR_FALL_M: f64 = 5.;
    let mut peak = (0, f64::MIN);
    let mut fell = false;
    for s in flown {
        if s.state.as_deref().is_some_and(|state| {
            ["descent", "pyro", "landed"]
                .iter()
                .any(|v| state.eq_ignore_ascii_case(v))
        }) {
            return true;
        }
        if let Some(altitude) = s.altitude_m {
            if altitude > peak.1 {
                peak = (s.timestamp_ms, altitude);
                fell = false;
            } else {
                fell |= s.timestamp_ms > peak.0 && peak.1 - altitude >= CLEAR_FALL_M;
            }
        }
    }
    fell
}
// A long flight streams its rows to flash, so its header holds the values from launch and the
// final ones follow the last row as `# FINAL_KEY=value`; those win.
fn log_summary(bytes: &[u8], header: HashMap<String, String>) -> BTreeMap<String, String> {
    let mut summary: BTreeMap<String, String> = header.into_iter().collect();
    for line in bytes.split(|&b| b == b'\n') {
        let line = String::from_utf8_lossy(line);
        let Some(comment) = line.trim().strip_prefix('#') else {
            continue;
        };
        let Some(entry) = comment.trim_start().strip_prefix("FINAL_") else {
            continue;
        };
        if let Some((key, value)) = entry.split_once('=') {
            summary.insert(key.trim().to_owned(), value.trim().to_owned());
        }
    }
    summary
}
// The parts are written rounded, so normalise; a zero or partial quaternion is no attitude.
fn quaternion(r: &ByteRecord, m: &HashMap<&str, usize>) -> Option<[f64; 4]> {
    let q = [
        parse_f64(r, m, "q_w")?,
        parse_f64(r, m, "q_x")?,
        parse_f64(r, m, "q_y")?,
        parse_f64(r, m, "q_z")?,
    ];
    let n = q.iter().map(|v| v * v).sum::<f64>().sqrt();
    (n > 0.5).then(|| q.map(|v| v / n))
}
// The device writes `# KEY=value` lines above the CSV column header; other comment lines are ignored.
fn header_values(bytes: &[u8]) -> HashMap<String, String> {
    let mut values = HashMap::new();
    for line in bytes.split(|&b| b == b'\n') {
        let line = String::from_utf8_lossy(line);
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Some(comment) = line.strip_prefix('#') else {
            break;
        };
        if let Some((key, value)) = comment.split_once('=') {
            values.insert(key.trim().to_owned(), value.trim().to_owned());
        }
    }
    values
}
fn header_number(values: &HashMap<String, String>, key: &str) -> Option<f64> {
    values
        .get(key)?
        .parse()
        .ok()
        .filter(|v: &f64| v.is_finite())
}
// All four must be valid; a partial set would compare against made-up values.
fn flight_settings(values: &HashMap<String, String>) -> Option<FlightSettings> {
    let setting = |key| header_number(values, key).filter(|v| *v >= 0.);
    Some(FlightSettings {
        estimated_height_m: setting("ESTIMATED_HEIGHT_M")?,
        height_margin_m: setting("HEIGHT_MARGIN_M")?,
        estimated_speed_mps: setting("ESTIMATED_SPEED_MPS")?,
        speed_margin_mps: setting("SPEED_MARGIN_MPS")?,
    })
}
// The device's own log CSVs use a semicolon delimiter; detect it from the header
// line instead of assuming a comma so real hardware exports parse correctly.
fn detect_delimiter(bytes: &[u8]) -> u8 {
    for line in bytes.split(|&b| b == b'\n') {
        let line = line.strip_suffix(b"\r").unwrap_or(line).trim_ascii();
        if line.is_empty() || line.starts_with(b"#") {
            continue;
        }
        let semicolons = line.iter().filter(|&&b| b == b';').count();
        let commas = line.iter().filter(|&&b| b == b',').count();
        return if semicolons > commas { b';' } else { b',' };
    }
    b','
}
fn idx<'a>(
    r: &'a ByteRecord,
    m: &std::collections::HashMap<&str, usize>,
    k: &str,
) -> Option<&'a [u8]> {
    Some(r.get(*m.get(k)?)?.trim_ascii())
}
fn text(r: &ByteRecord, m: &std::collections::HashMap<&str, usize>, k: &str) -> Option<String> {
    let b = idx(r, m, k)?;
    if b.is_empty() {
        None
    } else {
        std::str::from_utf8(b).ok().map(str::to_owned)
    }
}
fn parse_f64(r: &ByteRecord, m: &std::collections::HashMap<&str, usize>, k: &str) -> Option<f64> {
    text(r, m, k)?.parse().ok().filter(|v: &f64| v.is_finite())
}
fn parse_u64(r: &ByteRecord, m: &std::collections::HashMap<&str, usize>, k: &str) -> Option<u64> {
    text(r, m, k)?.parse().ok()
}
fn parse_bool(r: &ByteRecord, m: &std::collections::HashMap<&str, usize>, k: &str) -> Option<bool> {
    match text(r, m, k)?.to_ascii_lowercase().as_str() {
        "true" | "1" => Some(true),
        "false" | "0" => Some(false),
        _ => None,
    }
}
fn warn(c: &str, m: String, row: u64) -> DataWarning {
    DataWarning {
        code: c.into(),
        message: m,
        row: Some(row),
    }
}
pub fn analyze(s: &[TelemetrySample], warnings: Vec<DataWarning>) -> FlightAnalysis {
    let start = s.first().map_or(0, |v| v.timestamp_ms);
    let end = s.last().map_or(0, |v| v.timestamp_ms);
    let mut a = FlightAnalysis {
        start_timestamp_ms: start,
        end_timestamp_ms: end,
        duration_ms: end.saturating_sub(start),
        sample_count: s.len() as u64,
        warnings,
        altitude_curve: altitude_curve(s, start, end),
        ..Default::default()
    };
    let mut last = None;
    let mut health = BTreeSet::new();
    for x in s {
        extrema(
            x.altitude_m,
            &mut a.minimum_altitude_m,
            &mut a.maximum_altitude_m,
        );
        extrema(
            x.temperature_c,
            &mut a.minimum_temperature_c,
            &mut a.maximum_temperature_c,
        );
        if let Some(v) = x.vertical_velocity_mps {
            a.maximum_upward_velocity_mps =
                Some(a.maximum_upward_velocity_mps.map_or(v, |q| q.max(v)));
            a.maximum_downward_velocity_mps =
                Some(a.maximum_downward_velocity_mps.map_or(v, |q| q.min(v)))
        }
        if let Some(v) = x
            .acceleration_g
            .map(|v| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt())
        {
            a.maximum_acceleration_g = Some(a.maximum_acceleration_g.map_or(v, |q| q.max(v)))
        }
        if let Some(st) = &x.state {
            if last.as_ref() != Some(st) {
                a.state_transitions.push(StateTransition {
                    timestamp_ms: x.timestamp_ms,
                    state: st.clone(),
                });
                last = Some(st.clone())
            }
            match st.to_ascii_lowercase().as_str() {
                "boost" => {
                    a.first_boost_timestamp_ms.get_or_insert(x.timestamp_ms);
                }
                "coast" => {
                    a.first_coast_timestamp_ms.get_or_insert(x.timestamp_ms);
                }
                "pyro" => {
                    a.first_pyro_timestamp_ms.get_or_insert(x.timestamp_ms);
                }
                "landed" => {
                    a.landing_timestamp_ms.get_or_insert(x.timestamp_ms);
                }
                _ => {}
            }
        }
        if let Some(h) = x.health_bits.filter(|v| *v != 0) {
            health.insert(h);
        }
    }
    a.health_observations = health.into_iter().collect();
    a
}
const CURVE_POINTS: usize = 60;
/// The highest altitude in each of `CURVE_POINTS` equal parts of the log, so the peak is never lost.
fn altitude_curve(samples: &[TelemetrySample], start: u64, end: u64) -> Vec<f64> {
    let span = end.saturating_sub(start).max(1) as f64;
    let mut parts = [None::<f64>; CURVE_POINTS];
    let mut held = None;
    for (sample, altitude) in samples.iter().filter_map(|x| Some((x, x.altitude_m?))) {
        let position = sample.timestamp_ms.saturating_sub(start) as f64 / span;
        let part = &mut parts[((position * CURVE_POINTS as f64) as usize).min(CURVE_POINTS - 1)];
        *part = Some(part.map_or(altitude, |v| v.max(altitude)));
        held.get_or_insert(altitude);
    }
    if held.is_none() {
        return Vec::new();
    }
    parts
        .into_iter()
        .filter_map(|part| {
            held = part.or(held);
            held.map(|v| (v * 10.).round() / 10.)
        })
        .collect()
}
fn extrema(v: Option<f64>, min: &mut Option<f64>, max: &mut Option<f64>) {
    if let Some(v) = v {
        *min = Some(min.map_or(v, |q| q.min(v)));
        *max = Some(max.map_or(v, |q| q.max(v)))
    }
}

pub fn downsample(samples: &[TelemetrySample], limit: usize) -> Vec<TelemetrySample> {
    if samples.len() <= limit || limit < 4 {
        return samples.to_vec();
    }
    let bucket = (samples.len() as f64 / (limit - 2) as f64).ceil() as usize;
    let mut out = vec![samples[0].clone()];
    for chunk in samples[1..samples.len() - 1].chunks(bucket) {
        let min = chunk
            .iter()
            .min_by(|a, b| {
                a.altitude_m
                    .unwrap_or(0.)
                    .total_cmp(&b.altitude_m.unwrap_or(0.))
            })
            .unwrap();
        let max = chunk
            .iter()
            .max_by(|a, b| {
                a.altitude_m
                    .unwrap_or(0.)
                    .total_cmp(&b.altitude_m.unwrap_or(0.))
            })
            .unwrap();
        if min.timestamp_ms <= max.timestamp_ms {
            out.push(min.clone());
            if min.timestamp_ms != max.timestamp_ms {
                out.push(max.clone())
            }
        } else {
            out.push(max.clone());
            out.push(min.clone())
        }
    }
    out.push(samples.last().unwrap().clone());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_and_sorts() {
        let x = b"ms,state,ax_g,ay_g,az_g,altitude_m\n20,coast,0,0,2,8\n10,boost,0,0,3,4\n";
        let f = parse_reader(&x[..]).unwrap();
        assert_eq!(f.samples[0].timestamp_ms, 10);
        assert_eq!(f.analysis.maximum_acceleration_g, Some(3.));
        assert_eq!(f.analysis.state_transitions.len(), 2)
    }
    #[test]
    fn altitude_curve_keeps_the_peak_and_the_time_scale() {
        // Fast samples during the climb, then one gap of 9 s under the parachute.
        let mut log = String::from("ms,altitude_m\n");
        for i in 0..=100 {
            log.push_str(&format!(
                "{},{}\n",
                5000 + i * 10,
                if i == 50 { 300. } else { 1. }
            ));
        }
        log.push_str("15000,0\n");
        let curve = parse_reader(log.as_bytes())
            .unwrap()
            .analysis
            .altitude_curve;
        assert_eq!(curve.len(), CURVE_POINTS);
        assert_eq!(curve.iter().position(|v| *v == 300.), Some(3));
        assert_eq!(curve[30], 1.);
        assert_eq!(curve[CURVE_POINTS - 1], 0.);
        let without = parse_reader(&b"ms,state\n0,idle\n"[..]).unwrap();
        assert!(without.analysis.altitude_curve.is_empty());
    }
    #[test]
    fn reads_yaw_only_from_logs_that_have_it() {
        let new = b"ms;roll_deg;pitch_deg;health_bits;baro_rejected;yaw_deg\n10;-123.5;69.2;0;0;0.0\n60;-120.1;70.0;0;0;-12.5\n";
        let f = parse_reader(&new[..]).unwrap();
        assert_eq!(f.samples[1].yaw_deg, Some(-12.5));
        let old = b"ms;roll_deg;pitch_deg;health_bits;baro_rejected\n10;-123.5;69.2;0;0\n";
        assert_eq!(parse_reader(&old[..]).unwrap().samples[0].yaw_deg, None);
    }
    #[test]
    fn reads_attitude_columns_from_newer_logs() {
        let x = b"ms;state;att_valid;tilt_deg;tilt_dir_deg;spin_deg;q_w;q_x;q_y;q_z\n10;idle;1;10.3;122.3;0.0;0.7316;-0.1126;0.6724;0.0000\n60;boost;0;;;;;;;\n";
        let f = parse_reader(&x[..]).unwrap();
        let s = &f.samples[0];
        assert_eq!(s.attitude_valid, Some(true));
        assert_eq!(s.tilt_deg, Some(10.3));
        assert_eq!(s.tilt_direction_deg, Some(122.3));
        assert_eq!(s.spin_deg, Some(0.));
        let q = s.attitude_quaternion.unwrap();
        assert!((q.iter().map(|v| v * v).sum::<f64>() - 1.).abs() < 1e-9);
        assert!((q[0] - 0.7316).abs() < 1e-3);
        let empty = &f.samples[1];
        assert_eq!(empty.attitude_valid, Some(false));
        assert_eq!(empty.tilt_deg, None);
        assert_eq!(empty.attitude_quaternion, None);
        let old = b"ms;roll_deg;yaw_deg\n10;1;2\n";
        let f = parse_reader(&old[..]).unwrap();
        assert_eq!(f.samples[0].attitude_valid, None);
        assert_eq!(f.samples[0].attitude_quaternion, None);
    }
    #[test]
    fn zero_quaternion_is_no_attitude() {
        let x = b"ms;q_w;q_x;q_y;q_z\n10;0;0;0;0\n";
        assert_eq!(
            parse_reader(&x[..]).unwrap().samples[0].attitude_quaternion,
            None
        );
    }
    #[test]
    fn final_summary_lines_replace_header_values() {
        let x = b"# AstroNav Nano Flight Log\n# PYRO_BLOCKED_REASON=no_apogee\n# BARO_SEALED=NO\n# Samples: long flight\nms;altitude_m\n10;1\n# FINAL_PYRO_BLOCKED_REASON=none\n# FINAL_FAST_IMU_GAPS=3\n";
        let f = parse_reader(&x[..]).unwrap();
        let s = &f.analysis.log_summary;
        assert_eq!(
            s.get("PYRO_BLOCKED_REASON").map(String::as_str),
            Some("none")
        );
        assert_eq!(s.get("FAST_IMU_GAPS").map(String::as_str), Some("3"));
        assert_eq!(s.get("BARO_SEALED").map(String::as_str), Some("NO"));
        assert_eq!(f.samples.len(), 1);
    }
    #[test]
    fn parses_the_v129_sample_flight() {
        let f = parse_reader(&include_bytes!("../../tests/fixtures/flight_v129_attitude.csv")[..])
            .unwrap();
        assert_eq!(
            f.analysis.log_summary.get("ATTITUDE").map(String::as_str),
            Some("gyro_limit")
        );
        assert!(f.samples.iter().all(|s| s.attitude_quaternion.is_some()));
        assert!(f.samples.iter().any(|s| s.attitude_valid == Some(false)));
        assert!(
            !f.analysis
                .warnings
                .iter()
                .any(|w| w.code == "DUPLICATE_TIMESTAMP")
        );
    }
    #[test]
    fn summary_measures_from_the_launch_point_and_ignores_values_outside_the_flight() {
        let rows = "ms;state;altitude_m\n0;idle;500\n1000;boost;2\n3000;coast;102\n9000;landed;1\n9500;landed;400\n";
        let summary = |header: &str| {
            parse_reader(format!("{header}{rows}").as_bytes())
                .unwrap()
                .analysis
                .summary
        };
        assert_eq!(summary("").apogee_m, Some(100.));
        assert_eq!(summary("").flight_time_ms, Some(8000));
        assert_eq!(summary("# LAUNCH_ALTITUDE_M=0\n").apogee_m, Some(102.));
        assert_eq!(summary("# BARO_CLIMB_M=0.4\n").apogee_m, None);
        let bench = parse_reader(&b"ms;state;altitude_m\n0;idle;5\n10;idle;9\n"[..]).unwrap();
        assert_eq!(bench.analysis.summary, FlightSummary::default());
    }
    #[test]
    fn summary_has_an_apogee_only_when_the_climb_ended() {
        let apogee = |rows: &str| {
            parse_reader(
                format!("ms;state;altitude_m\n0;boost;0\n1000;coast;50\n{rows}").as_bytes(),
            )
            .unwrap()
            .analysis
            .summary
            .apogee_m
        };
        assert_eq!(apogee("2000;coast;90\n"), None);
        assert_eq!(apogee("2000;fault;90\n"), None);
        assert_eq!(apogee("2000;coast;90\n2000;coast;80\n"), None);
        assert_eq!(apogee("2000;coast;90\n3000;descent;89\n"), Some(90.));
        assert_eq!(apogee("2000;coast;90\n3000;coast;80\n"), Some(90.));
    }
    #[test]
    fn missing_ms_rejected() {
        assert!(parse_reader(&b"state\nboost\n"[..]).is_err())
    }
    #[test]
    fn parses_pyro_fired() {
        let x = b"# AstroNav Nano flight log\n# serial=NANO-1\nms,pyro\n10,FALSE\n20,TRUE\n";
        let f = parse_reader(&x[..]).unwrap();
        assert_eq!(f.samples[0].pyro_fired, Some(false));
        assert_eq!(f.samples[1].pyro_fired, Some(true));
    }
    #[test]
    fn parses_semicolon_delimited_device_export() {
        let x = b"# AstroNav Nano Flight Log\n# Flight Number: 1\n# Boot Time Ms: 0\n# Samples: 2\nms;state;power;pyro;altitude_m;estimated_apogee_drop_m;actual_apogee_drop_m;apogee_drop_error_m\n10;boost;USB;0;1.5;0.93;0.22;-0.71\n20;coast;USB;1;2.5;0.93;0.25;-0.68\n";
        let f = parse_reader(&x[..]).unwrap();
        assert_eq!(f.samples.len(), 2);
        assert_eq!(f.samples[0].state.as_deref(), Some("boost"));
        assert_eq!(f.samples[1].altitude_m, Some(2.5));
        assert_eq!(f.samples[0].pyro_fired, Some(false));
        assert_eq!(f.samples[1].pyro_fired, Some(true));
        assert_eq!(f.samples[0].estimated_apogee_drop_m, Some(0.93));
        assert_eq!(f.samples[0].actual_apogee_drop_m, Some(0.22));
        assert_eq!(f.samples[0].apogee_drop_error_m, Some(-0.71));
        assert_eq!(f.analysis.flight_settings, None);
        assert_eq!(f.analysis.launch_altitude_m, None);
    }
    fn log_with_header(header: &str) -> FlightData {
        let x = format!(
            "# AstroNav Nano Flight Log\n# Flight Number: 3\n{header}ms;altitude_m\n10;1.5\n20;2.5\n"
        );
        parse_reader(x.as_bytes()).unwrap()
    }
    const FULL_SETTINGS: &str = "# ESTIMATED_HEIGHT_M=320.00\n# HEIGHT_MARGIN_M=96.00\n# ESTIMATED_SPEED_MPS=85.00\n# SPEED_MARGIN_MPS=26.00\n";
    #[test]
    fn parses_flight_settings_from_header() {
        let f = log_with_header(&format!("# LAUNCH_ALTITUDE_M=1.25\n{FULL_SETTINGS}"));
        assert_eq!(
            f.analysis.flight_settings,
            Some(FlightSettings {
                estimated_height_m: 320.,
                height_margin_m: 96.,
                estimated_speed_mps: 85.,
                speed_margin_mps: 26.,
            })
        );
        assert_eq!(f.analysis.launch_altitude_m, Some(1.25));
        assert_eq!(f.samples.len(), 2);
    }
    #[test]
    fn partial_flight_settings_are_ignored() {
        let f = log_with_header(
            "# ESTIMATED_HEIGHT_M=320.00\n# HEIGHT_MARGIN_M=96.00\n# ESTIMATED_SPEED_MPS=85.00\n",
        );
        assert_eq!(f.analysis.flight_settings, None);
    }
    #[test]
    fn non_numeric_setting_is_ignored() {
        let f = log_with_header(
            "# LAUNCH_ALTITUDE_M=none\n# ESTIMATED_HEIGHT_M=320.00\n# HEIGHT_MARGIN_M=96.00\n# ESTIMATED_SPEED_MPS=85.00\n# SPEED_MARGIN_MPS=none\n",
        );
        assert_eq!(f.analysis.flight_settings, None);
        assert_eq!(f.analysis.launch_altitude_m, None);
    }
    #[test]
    fn negative_setting_is_ignored() {
        let f =
            log_with_header(&FULL_SETTINGS.replace("HEIGHT_MARGIN_M=96.00", "HEIGHT_MARGIN_M=-1"));
        assert_eq!(f.analysis.flight_settings, None);
    }
}
