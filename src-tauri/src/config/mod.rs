use crate::{
    domain::{DeviceDebug, DeviceProfile, EditableSettings, HealthCheck, SettingsDocument},
    error::{AppError, Result},
};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs, path::Path};

#[derive(Debug, Clone)]
pub struct IniDocument {
    raw: String,
    entries: HashMap<(String, String), Entry>,
}
#[derive(Debug, Clone)]
struct Entry {
    value: String,
    value_start: usize,
    value_end: usize,
}
impl IniDocument {
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        let raw = std::str::from_utf8(bytes)
            .map_err(|_| AppError::InvalidIni("file is not valid UTF-8/ASCII".into()))?
            .to_string();
        let mut section = String::new();
        let mut entries = HashMap::new();
        // Editors such as Notepad may save a UTF-8 BOM. It stays in `raw` so a
        // rewrite preserves it, and offsets keep counting from the start of `raw`.
        let bom = if raw.starts_with('\u{feff}') {
            '\u{feff}'.len_utf8()
        } else {
            0
        };
        let mut offset = bom;
        for line in raw[bom..].split_inclusive('\n') {
            let body = line.trim_end_matches(['\r', '\n']);
            let trimmed = body.trim();
            if let Some(name) = section_header(trimmed) {
                section = name.trim().to_ascii_lowercase();
            } else if !trimmed.is_empty()
                && !trimmed.starts_with([';', '#'])
                && let Some(eq) = body.find('=')
            {
                let key = body[..eq].trim().to_ascii_uppercase();
                if !key.is_empty() {
                    let after = &body[eq + 1..];
                    let lead = after.len() - after.trim_start().len();
                    let value_trim = after.trim();
                    let start = offset + eq + 1 + lead;
                    let end = start + value_trim.len();
                    let id = (section.clone(), key);
                    if entries.contains_key(&id) {
                        return Err(AppError::InvalidIni(format!(
                            "duplicate key {} in [{}]",
                            id.1, id.0
                        )));
                    }
                    entries.insert(
                        id,
                        Entry {
                            value: value_trim.into(),
                            value_start: start,
                            value_end: end,
                        },
                    );
                }
            }
            offset += line.len();
        }
        Ok(Self { raw, entries })
    }
    pub fn get(&self, section: &str, key: &str) -> Option<&str> {
        self.entries
            .get(&(section.to_ascii_lowercase(), key.to_ascii_uppercase()))
            .map(|e| e.value.as_str())
    }
    pub fn replace(&self, values: &[(&str, String)]) -> Result<String> {
        let mut replacements = Vec::new();
        for (k, v) in values {
            let e = self
                .entries
                .get(&("settings".into(), k.to_string()))
                .ok_or_else(|| AppError::InvalidIni(format!("missing [settings] {k}")))?;
            replacements.push((e.value_start, e.value_end, v));
        }
        replacements.sort_by_key(|x| std::cmp::Reverse(x.0));
        let mut out = self.raw.clone();
        for (s, e, v) in replacements {
            out.replace_range(s..e, v)
        }
        Ok(out)
    }
}
/// The name in a `[section]` line, which may be followed by a `;` or `#` comment.
fn section_header(line: &str) -> Option<&str> {
    let (name, rest) = line.strip_prefix('[')?.split_once(']')?;
    let rest = rest.trim_start();
    (rest.is_empty() || rest.starts_with([';', '#'])).then_some(name)
}
fn finite(doc: &IniDocument, s: &str, k: &str) -> Option<f64> {
    doc.get(s, k)?.parse::<f64>().ok().filter(|v| v.is_finite())
}
fn uint(doc: &IniDocument, s: &str, k: &str) -> Option<u64> {
    doc.get(s, k)?.parse().ok()
}
fn hex32(doc: &IniDocument, s: &str, k: &str) -> Option<String> {
    let value = doc.get(s, k)?;
    u32::from_str_radix(value, 16)
        .ok()
        .map(|_| value.to_owned())
}
fn boolv(doc: &IniDocument, s: &str, k: &str) -> Option<bool> {
    match doc.get(s, k)?.to_ascii_lowercase().as_str() {
        "true" | "yes" | "on" | "1" => Some(true),
        "false" | "no" | "off" | "0" => Some(false),
        _ => None,
    }
}
pub fn settings(doc: &IniDocument) -> Result<EditableSettings> {
    Ok(EditableSettings {
        estimated_height_m: optional_setting(doc, "ESTIMATED_HEIGHT_M")?,
        height_margin_m: optional_setting(doc, "HEIGHT_MARGIN_M")?,
        estimated_speed_mps: optional_setting(doc, "ESTIMATED_SPEED_MPS")?,
        speed_margin_mps: optional_setting(doc, "SPEED_MARGIN_MPS")?,
        launch_threshold_g: optional_setting(doc, "LAUNCH_THRESHOLD_G")?,
        fire_pyro_apogee: optional_bool_setting(doc, "FIRE_PYRO_APOGEE")?,
        min_pyro_fire_height_m: setting_if_present(doc, MIN_PYRO_FIRE_HEIGHT_M)?,
        led_brightness_pct: setting_if_present(doc, LED_BRIGHTNESS_PCT)?,
        led_mode: led_mode_if_present(doc)?,
        apogee_pyro_delay_s: setting_if_present(doc, APOGEE_PYRO_DELAY_S)?,
        rocket_name: doc.get("settings", ROCKET_NAME).map(clean_rocket_name),
    })
}
const MIN_PYRO_FIRE_HEIGHT_M: &str = "MIN_PYRO_FIRE_HEIGHT_M";
/// Lowest minimum pyro height the application writes. Firmware v1.2.6 and later
/// enforce the same floor, so a lower value could never take effect anyway.
const MIN_PYRO_FIRE_HEIGHT_FLOOR_M: f64 = 5.;
/// Settings introduced by newer Nano firmware. Older firmware leaves them out of
/// Settings.ini; they are then read as unset, hidden in the UI and never written.
const OPTIONAL_SETTINGS: &[&str] = &[
    MIN_PYRO_FIRE_HEIGHT_M,
    APOGEE_PYRO_DELAY_S,
    LED_BRIGHTNESS_PCT,
    LED_MODE,
    ROCKET_NAME,
];
const APOGEE_PYRO_DELAY_S: &str = "APOGEE_PYRO_DELAY_S";
/// Longest delay the firmware accepts; it rejects anything above it.
const APOGEE_PYRO_DELAY_MAX_S: f64 = 10.;
const ROCKET_NAME: &str = "ROCKET_NAME";
/// The firmware keeps at most this many characters of `ROCKET_NAME`.
pub const ROCKET_NAME_MAX_LENGTH: usize = 24;
/// Printable ASCII the firmware keeps in `ROCKET_NAME`: these could break an INI or CSV reader.
const ROCKET_NAME_FORBIDDEN: &[char] = &[';', '#', '=', '[', ']', '"', '\\'];
fn rocket_name_char(c: char) -> bool {
    (' '..='~').contains(&c) && !ROCKET_NAME_FORBIDDEN.contains(&c)
}
/// The name exactly as the firmware will keep it: allowed characters only, trimmed, at most
/// `ROCKET_NAME_MAX_LENGTH` characters.
fn clean_rocket_name(raw: &str) -> String {
    let allowed: String = raw.chars().filter(|c| rocket_name_char(*c)).collect();
    let kept: String = allowed
        .trim_start()
        .chars()
        .take(ROCKET_NAME_MAX_LENGTH)
        .collect();
    kept.trim_end().to_owned()
}
const LED_BRIGHTNESS_PCT: &str = "LED_BRIGHTNESS_PCT";
const LED_MODE: &str = "LED_MODE";
/// Values the firmware accepts for `LED_MODE`. It treats anything else as BOTH.
const LED_MODES: &[&str] = &["BOTH", "LED1", "LED2", "OFF"];
/// Optional settings the connected firmware does not write, named like the
/// serialized `EditableSettings` fields.
pub fn missing_settings(doc: &IniDocument) -> Vec<String> {
    OPTIONAL_SETTINGS
        .iter()
        .filter(|key| doc.get("settings", key).is_none())
        .map(|key| field_name(key))
        .collect()
}
/// `MIN_PYRO_FIRE_HEIGHT_M` -> `minPyroFireHeightM`: each struct field is the
/// lowercased key, and serde renames it to camelCase.
fn field_name(key: &str) -> String {
    let mut name = String::with_capacity(key.len());
    let mut upper = false;
    for c in key.chars() {
        if c == '_' {
            upper = true;
        } else {
            name.push(if upper {
                c.to_ascii_uppercase()
            } else {
                c.to_ascii_lowercase()
            });
            upper = false;
        }
    }
    name
}
fn setting_if_present(d: &IniDocument, k: &str) -> Result<Option<f64>> {
    if d.get("settings", k).is_none() {
        return Ok(None);
    }
    optional_setting(d, k)
}
/// `LED_MODE` as written by the firmware, uppercased. An unknown value is read as unset,
/// like an empty one, so the UI asks for a choice instead of refusing the whole file.
fn led_mode_if_present(d: &IniDocument) -> Result<Option<String>> {
    let Some(raw) = d.get("settings", LED_MODE) else {
        return Ok(None);
    };
    let mode = raw.trim().to_ascii_uppercase();
    Ok(LED_MODES.contains(&mode.as_str()).then_some(mode))
}
fn optional_setting(d: &IniDocument, k: &str) -> Result<Option<f64>> {
    let raw = d
        .get("settings", k)
        .ok_or_else(|| AppError::InvalidIni(format!("missing [settings] {k}")))?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    raw.parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
        .map(Some)
        .ok_or_else(|| AppError::InvalidIni(format!("invalid [settings] {k}")))
}
fn optional_bool_setting(d: &IniDocument, k: &str) -> Result<Option<bool>> {
    let raw = d
        .get("settings", k)
        .ok_or_else(|| AppError::InvalidIni(format!("missing [settings] {k}")))?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    boolv(d, "settings", k)
        .map(Some)
        .ok_or_else(|| AppError::InvalidIni(format!("invalid [settings] {k}")))
}
/// Validates an update against the file it will be written to, and drops
/// optional values the connected firmware does not support.
pub fn validate(doc: &IniDocument, mut s: EditableSettings) -> Result<EditableSettings> {
    // The firmware rejects estimates above these limits.
    check(
        "ESTIMATED_HEIGHT_M",
        s.estimated_height_m,
        0.,
        Some(100000.),
    )?;
    check("HEIGHT_MARGIN_M", s.height_margin_m, 0., Some(1000.))?;
    check(
        "ESTIMATED_SPEED_MPS",
        s.estimated_speed_mps,
        0.,
        Some(3000.),
    )?;
    check("SPEED_MARGIN_MPS", s.speed_margin_mps, 0., Some(1000.))?;
    check("LAUNCH_THRESHOLD_G", s.launch_threshold_g, 1.15, Some(4.))?;
    s.fire_pyro_apogee.ok_or_else(|| AppError::InvalidSetting {
        field: "FIRE_PYRO_APOGEE".into(),
        message: "a value is required before saving".into(),
    })?;
    if doc.get("settings", MIN_PYRO_FIRE_HEIGHT_M).is_some() {
        check(
            MIN_PYRO_FIRE_HEIGHT_M,
            s.min_pyro_fire_height_m,
            MIN_PYRO_FIRE_HEIGHT_FLOOR_M,
            Some(10000.),
        )?;
    } else {
        s.min_pyro_fire_height_m = None;
    }
    if doc.get("settings", APOGEE_PYRO_DELAY_S).is_some() {
        check(
            APOGEE_PYRO_DELAY_S,
            s.apogee_pyro_delay_s,
            0.,
            Some(APOGEE_PYRO_DELAY_MAX_S),
        )?;
    } else {
        s.apogee_pyro_delay_s = None;
    }
    if doc.get("settings", ROCKET_NAME).is_some() {
        let name = s.rocket_name.as_deref().unwrap_or("").trim();
        if name.chars().count() > ROCKET_NAME_MAX_LENGTH {
            return Err(AppError::InvalidSetting {
                field: ROCKET_NAME.into(),
                message: format!("must be at most {ROCKET_NAME_MAX_LENGTH} characters"),
            });
        }
        if let Some(bad) = name.chars().find(|c| !rocket_name_char(*c)) {
            return Err(AppError::InvalidSetting {
                field: ROCKET_NAME.into(),
                message: format!("cannot contain '{bad}'"),
            });
        }
        s.rocket_name = Some(name.to_owned());
    } else {
        s.rocket_name = None;
    }
    if doc.get("settings", LED_BRIGHTNESS_PCT).is_some() {
        check(LED_BRIGHTNESS_PCT, s.led_brightness_pct, 1., Some(100.))?;
    } else {
        s.led_brightness_pct = None;
    }
    if doc.get("settings", LED_MODE).is_some() {
        let mode = s
            .led_mode
            .as_deref()
            .map(|mode| mode.trim().to_ascii_uppercase())
            .ok_or_else(|| AppError::InvalidSetting {
                field: LED_MODE.into(),
                message: "a value is required before saving".into(),
            })?;
        if !LED_MODES.contains(&mode.as_str()) {
            return Err(AppError::InvalidSetting {
                field: LED_MODE.into(),
                message: format!("must be one of {}", LED_MODES.join(", ")),
            });
        }
        s.led_mode = Some(mode);
    } else {
        s.led_mode = None;
    }
    Ok(s)
}
fn check(field: &str, v: Option<f64>, min: f64, max: Option<f64>) -> Result<()> {
    let v = v.ok_or_else(|| AppError::InvalidSetting {
        field: field.into(),
        message: "a value is required before saving".into(),
    })?;
    if !v.is_finite() || v < min || max.is_some_and(|m| v > m) {
        Err(AppError::InvalidSetting {
            field: field.into(),
            message: match max {
                Some(m) => format!("must be between {min} and {m}"),
                None => format!("must be {min} or greater"),
            },
        })
    } else {
        Ok(())
    }
}
pub fn profile(d: &IniDocument) -> DeviceProfile {
    DeviceProfile {
        serial_number: d.get("profile", "SERIAL_NUMBER").map(str::to_owned),
        flash_stamp: d.get("profile", "FLASH_STAMP").map(str::to_owned),
        last_flash_stamp: d.get("profile", "LAST_FLASH_STAMP").map(str::to_owned),
        flight_count: uint(d, "profile", "FLIGHT_COUNT"),
        log_count: uint(d, "profile", "LOG_COUNT"),
        max_flight_altitude_m: finite(d, "profile", "MAX_FLIGHT_ALTITUDE_M"),
        max_flight_speed_mps: finite(d, "profile", "MAX_FLIGHT_SPEED_MPS"),
        last_flight_altitude_m: finite(d, "profile", "LAST_FLIGHT_ALTITUDE_M"),
        last_flight_speed_mps: finite(d, "profile", "LAST_FLIGHT_SPEED_MPS"),
        version: d.get("profile", "VERSION").map(str::to_owned),
        current_firmware_version: d
            .get("profile", "CURRENT_FIRMWARE_VERSION")
            .map(str::to_owned),
        checksum: hex32(d, "profile", "CHECKSUM"),
    }
}
pub fn debug(d: &IniDocument) -> DeviceDebug {
    let names = [
        "CORE_TICK_OK",
        "HEAP_OK",
        "SPI_OK",
        "IMU_WHOAMI_OK",
        "IMU_CONFIG_OK",
        "IMU_STREAM_OK",
        "BARO_OK",
        "FLASH_FS_OK",
        "USB_STORAGE_OK",
        "VIN_OK",
    ];
    let healthy = boolv(d, "debug", "HEALTHY");
    let warning = boolv(d, "debug", "WARNING").or_else(|| healthy.map(|value| !value));
    let critical = boolv(d, "debug", "CRITICAL").or_else(|| healthy.map(|value| !value));
    let checks = names
        .into_iter()
        .map(|n| HealthCheck {
            name: n.into(),
            value: boolv(d, "debug", n).or(healthy),
        })
        .collect();
    DeviceDebug {
        fault_reason: d.get("debug", "FAULT_REASON").map(str::to_owned),
        runtime_mode: d.get("debug", "RUNTIME_MODE").map(str::to_owned),
        state: d.get("debug", "STATE").map(str::to_owned),
        power_mode: d.get("debug", "POWER_MODE").map(str::to_owned),
        vin_voltage: finite(d, "debug", "VIN_VOLTAGE"),
        health_bits: uint(d, "debug", "HEALTH_BITS").and_then(|v| u8::try_from(v).ok()),
        healthy,
        warning,
        critical,
        checks,
    }
}
/// Number of status LEDs the firmware reports for this board, if it reports one.
pub fn status_led_count(doc: &IniDocument) -> Option<u8> {
    doc.get("otp", "BOARD_STATUS_LEDS")?
        .parse()
        .ok()
        .filter(|count| (1..=8).contains(count))
}
pub fn revision(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
pub fn load(path: &Path) -> Result<(IniDocument, SettingsDocument, Vec<u8>)> {
    let bytes = fs::read(path).map_err(|e| AppError::read(path, e))?;
    let doc = IniDocument::parse(&bytes)?;
    let result = SettingsDocument {
        settings: settings(&doc)?,
        profile: profile(&doc),
        debug: debug(&doc),
        revision: revision(&bytes),
        missing_settings: missing_settings(&doc),
        status_led_count: status_led_count(&doc),
    };
    Ok((doc, result, bytes))
}
pub fn persisted(s: &EditableSettings) -> Vec<(&'static str, String)> {
    let mut values = vec![
        (
            "ESTIMATED_HEIGHT_M",
            s.estimated_height_m
                .map(|v| v.to_string())
                .unwrap_or_default(),
        ),
        (
            "HEIGHT_MARGIN_M",
            s.height_margin_m.map(|v| v.to_string()).unwrap_or_default(),
        ),
        (
            "ESTIMATED_SPEED_MPS",
            s.estimated_speed_mps
                .map(|v| v.to_string())
                .unwrap_or_default(),
        ),
        (
            "SPEED_MARGIN_MPS",
            s.speed_margin_mps
                .map(|v| v.to_string())
                .unwrap_or_default(),
        ),
        (
            "LAUNCH_THRESHOLD_G",
            s.launch_threshold_g
                .map(|v| v.to_string())
                .unwrap_or_default(),
        ),
        (
            "FIRE_PYRO_APOGEE",
            s.fire_pyro_apogee
                .map(|v| if v { "TRUE".into() } else { "FALSE".into() })
                .unwrap_or_default(),
        ),
    ];
    if let Some(height) = s.min_pyro_fire_height_m {
        values.push((MIN_PYRO_FIRE_HEIGHT_M, height.to_string()));
    }
    if let Some(brightness) = s.led_brightness_pct {
        values.push((LED_BRIGHTNESS_PCT, brightness.to_string()));
    }
    if let Some(mode) = &s.led_mode {
        values.push((LED_MODE, mode.clone()));
    }
    if let Some(delay) = s.apogee_pyro_delay_s {
        values.push((APOGEE_PYRO_DELAY_S, delay.to_string()));
    }
    if let Some(name) = &s.rocket_name {
        values.push((ROCKET_NAME, name.clone()));
    }
    values
}

#[cfg(test)]
mod tests {
    use super::*;
    const X: &str = "; hi\r\n[settings]\r\nESTIMATED_HEIGHT_M = 10.0\r\nHEIGHT_MARGIN_M=20\r\nESTIMATED_SPEED_MPS=30\r\nSPEED_MARGIN_MPS=40\r\nLAUNCH_THRESHOLD_G=2.0\r\nFIRE_PYRO_APOGEE=FALSE\r\n[future]\r\nX = yes\r\n";
    #[test]
    fn preserves() {
        let d = IniDocument::parse(X.as_bytes()).unwrap();
        let mut s = settings(&d).unwrap();
        s.launch_threshold_g = Some(3.5);
        let out = d.replace(&persisted(&s)).unwrap();
        assert!(out.contains("; hi\r\n"));
        assert!(out.contains("[future]\r\nX = yes"));
        assert!(out.contains("LAUNCH_THRESHOLD_G=3.5"));
    }
    #[test]
    fn ranges() {
        let d = IniDocument::parse(X.as_bytes()).unwrap();
        let mut s = settings(&d).unwrap();
        s.launch_threshold_g = Some(f64::NAN);
        assert!(validate(&d, s.clone()).is_err());
        s.launch_threshold_g = Some(4.01);
        assert!(validate(&d, s.clone()).is_err());
        s.launch_threshold_g = Some(2.);
        s.estimated_height_m = Some(100000.);
        s.estimated_speed_mps = Some(3000.);
        assert!(validate(&d, s.clone()).is_ok());
        s.estimated_height_m = Some(100000.1);
        assert!(validate(&d, s.clone()).is_err());
        s.estimated_height_m = Some(10.);
        s.estimated_speed_mps = Some(3000.1);
        assert!(validate(&d, s).is_err())
    }
    #[test]
    fn accepts_a_bom_and_commented_section_headers() {
        let raw = format!(
            "\u{feff}{}",
            X.replace("[settings]", "[settings] ; editable")
                .replace("[future]", "[future]# new")
        );
        let d = IniDocument::parse(raw.as_bytes()).unwrap();
        let mut s = settings(&d).unwrap();
        assert_eq!(s.estimated_height_m, Some(10.));
        assert_eq!(d.get("future", "X"), Some("yes"));
        s.launch_threshold_g = Some(3.5);
        let out = d.replace(&persisted(&s)).unwrap();
        assert!(out.starts_with("\u{feff}; hi\r\n[settings] ; editable\r\n"));
        assert!(out.contains("LAUNCH_THRESHOLD_G=3.5\r\n"));
        // Values keep their text even when they look like a header.
        let d = IniDocument::parse(b"[a]\nK=[x] ; y\n").unwrap();
        assert_eq!(d.get("a", "K"), Some("[x] ; y"));
    }
    #[test]
    fn missing_setting_names_match_the_serialized_fields() {
        let json =
            serde_json::to_value(settings(&IniDocument::parse(X.as_bytes()).unwrap()).unwrap())
                .unwrap();
        for key in OPTIONAL_SETTINGS {
            assert!(
                json.get(field_name(key)).is_some(),
                "{key} has no field {}",
                field_name(key)
            );
        }
    }
    #[test]
    fn min_pyro_fire_height_is_optional_for_older_firmware() {
        let old = IniDocument::parse(X.as_bytes()).unwrap();
        let values = settings(&old).unwrap();
        assert_eq!(values.min_pyro_fire_height_m, None);
        assert_eq!(
            missing_settings(&old),
            vec![
                "minPyroFireHeightM",
                "apogeePyroDelayS",
                "ledBrightnessPct",
                "ledMode",
                "rocketName"
            ]
        );
        let mut update = values.clone();
        update.min_pyro_fire_height_m = Some(5.);
        let update = validate(&old, update).unwrap();
        assert!(
            !old.replace(&persisted(&update))
                .unwrap()
                .contains("MIN_PYRO")
        );

        let raw = X.replace(
            "FIRE_PYRO_APOGEE=FALSE\r\n",
            "FIRE_PYRO_APOGEE=FALSE\r\nMIN_PYRO_FIRE_HEIGHT_M=5.0\r\n",
        );
        let new = IniDocument::parse(raw.as_bytes()).unwrap();
        let mut update = settings(&new).unwrap();
        assert_eq!(update.min_pyro_fire_height_m, Some(5.));
        assert_eq!(
            missing_settings(&new),
            vec![
                "apogeePyroDelayS",
                "ledBrightnessPct",
                "ledMode",
                "rocketName"
            ]
        );
        update.min_pyro_fire_height_m = Some(10000.5);
        assert!(validate(&new, update.clone()).is_err());
        update.min_pyro_fire_height_m = None;
        assert!(validate(&new, update.clone()).is_err());
        update.min_pyro_fire_height_m = Some(0.);
        assert!(validate(&new, update.clone()).is_err());
        update.min_pyro_fire_height_m = Some(4.9);
        assert!(validate(&new, update.clone()).is_err());
        update.min_pyro_fire_height_m = Some(5.);
        let update = validate(&new, update).unwrap();
        assert!(
            new.replace(&persisted(&update))
                .unwrap()
                .contains("MIN_PYRO_FIRE_HEIGHT_M=5\r\n")
        );
    }
    #[test]
    fn pyro_delay_and_rocket_name_are_optional_validated_and_written_in_place() {
        let old = IniDocument::parse(X.as_bytes()).unwrap();
        let mut update = settings(&old).unwrap();
        update.apogee_pyro_delay_s = Some(2.);
        update.rocket_name = Some("Falcon".into());
        let update = validate(&old, update).unwrap();
        let written = old.replace(&persisted(&update)).unwrap();
        assert!(!written.contains("APOGEE_PYRO_DELAY_S") && !written.contains("ROCKET_NAME"));

        let raw = X.replace(
            "FIRE_PYRO_APOGEE=FALSE\r\n",
            "FIRE_PYRO_APOGEE=FALSE\r\nAPOGEE_PYRO_DELAY_S=0.0\r\nROCKET_NAME=\r\n",
        );
        let new = IniDocument::parse(raw.as_bytes()).unwrap();
        let mut update = settings(&new).unwrap();
        assert_eq!(update.apogee_pyro_delay_s, Some(0.));
        assert_eq!(update.rocket_name.as_deref(), Some(""));
        assert!(!missing_settings(&new).contains(&"rocketName".to_owned()));

        for bad in [-0.1, 10.1, f64::NAN] {
            update.apogee_pyro_delay_s = Some(bad);
            assert!(
                validate(&new, update.clone()).is_err(),
                "delay {bad} accepted"
            );
        }
        update.apogee_pyro_delay_s = Some(1.5);
        for bad in [
            "A".repeat(25),
            "semi;colon".into(),
            "caf\u{e9}".into(),
            "q\"uote".into(),
        ] {
            update.rocket_name = Some(bad.clone());
            assert!(
                validate(&new, update.clone()).is_err(),
                "name {bad:?} accepted"
            );
        }
        update.rocket_name = Some("  Falcon 9 (Block-5)!  ".into());
        let update = validate(&new, update).unwrap();
        assert_eq!(update.rocket_name.as_deref(), Some("Falcon 9 (Block-5)!"));
        let written = new.replace(&persisted(&update)).unwrap();
        assert!(written.contains("APOGEE_PYRO_DELAY_S=1.5\r\n"));
        assert!(written.contains("ROCKET_NAME=Falcon 9 (Block-5)!\r\n"));

        let messy = X.replace(
            "FIRE_PYRO_APOGEE=FALSE\r\n",
            "FIRE_PYRO_APOGEE=FALSE\r\nROCKET_NAME=  \u{e9} Bad\"Name that is far too long for it  \r\n",
        );
        let name = settings(&IniDocument::parse(messy.as_bytes()).unwrap())
            .unwrap()
            .rocket_name;
        assert_eq!(
            name.as_deref(),
            Some("BadName that is far too"),
            "read as the firmware keeps it"
        );
    }
    #[test]
    fn led_settings_are_optional_validated_and_written_in_place() {
        let old = IniDocument::parse(X.as_bytes()).unwrap();
        let mut update = settings(&old).unwrap();
        assert_eq!(update.led_brightness_pct, None);
        assert_eq!(update.led_mode, None);
        update.led_brightness_pct = Some(40.);
        update.led_mode = Some("OFF".into());
        let update = validate(&old, update).unwrap();
        let written = old.replace(&persisted(&update)).unwrap();
        assert!(
            !written.contains("LED_"),
            "older firmware never gets the LED keys"
        );

        let raw = X.replace(
            "FIRE_PYRO_APOGEE=FALSE\r\n",
            "FIRE_PYRO_APOGEE=FALSE\r\n; Status LEDs\r\nLED_BRIGHTNESS_PCT=16\r\nLED_MODE=BOTH\r\n",
        );
        let new = IniDocument::parse(raw.as_bytes()).unwrap();
        let mut update = settings(&new).unwrap();
        assert_eq!(update.led_brightness_pct, Some(16.));
        assert_eq!(update.led_mode.as_deref(), Some("BOTH"));
        assert!(
            missing_settings(&new)
                .iter()
                .all(|name| !name.starts_with("led"))
        );
        assert_eq!(
            status_led_count(&new),
            None,
            "older firmware does not report its LEDs"
        );
        for (value, expected) in [("1", Some(1)), ("2", Some(2)), ("0", None), ("x", None)] {
            let raw = format!("[otp]\r\nBOARD_STATUS_LEDS={value}\r\n");
            assert_eq!(
                status_led_count(&IniDocument::parse(raw.as_bytes()).unwrap()),
                expected
            );
        }

        for bad in [0., 0.5, 100.5, f64::NAN] {
            update.led_brightness_pct = Some(bad);
            assert!(
                validate(&new, update.clone()).is_err(),
                "brightness {bad} accepted"
            );
        }
        update.led_brightness_pct = None;
        assert!(validate(&new, update.clone()).is_err());
        update.led_brightness_pct = Some(5.);
        update.led_mode = Some("led3".into());
        assert!(validate(&new, update.clone()).is_err());
        update.led_mode = None;
        assert!(validate(&new, update.clone()).is_err());
        update.led_mode = Some("led2".into());
        let update = validate(&new, update).unwrap();
        assert_eq!(update.led_mode.as_deref(), Some("LED2"));
        let written = new.replace(&persisted(&update)).unwrap();
        assert!(written.contains("; Status LEDs\r\nLED_BRIGHTNESS_PCT=5\r\nLED_MODE=LED2\r\n"));

        let unknown =
            IniDocument::parse(raw.replace("LED_MODE=BOTH", "LED_MODE=SPARKLE").as_bytes())
                .unwrap();
        assert_eq!(settings(&unknown).unwrap().led_mode, None);
    }
    #[test]
    fn accepts_blank_factory_settings_and_debug_checks() {
        let raw = "[settings]\nESTIMATED_HEIGHT_M=\nHEIGHT_MARGIN_M=\nESTIMATED_SPEED_MPS=\nSPEED_MARGIN_MPS=\nLAUNCH_THRESHOLD_G=\nFIRE_PYRO_APOGEE=FALSE\n[debug]\nHEALTHY=TRUE\nCORE_TICK_OK=TRUE\nWARNING=FALSE\nCRITICAL=FALSE\n";
        let document = IniDocument::parse(raw.as_bytes()).unwrap();
        let values = settings(&document).unwrap();
        assert_eq!(values.estimated_height_m, None);
        assert!(matches!(
            validate(&document, values),
            Err(AppError::InvalidSetting { .. })
        ));
        let health = debug(&document);
        assert_eq!(health.warning, Some(false));
        assert_eq!(health.critical, Some(false));
        assert_eq!(health.checks[0].value, Some(true));
    }

    #[test]
    fn rejects_invalid_boolean_values() {
        let raw = "[settings]\nESTIMATED_HEIGHT_M=1\nHEIGHT_MARGIN_M=1\nESTIMATED_SPEED_MPS=1\nSPEED_MARGIN_MPS=1\nLAUNCH_THRESHOLD_G=2\nFIRE_PYRO_APOGEE=FALSE\n[debug]\nHEALTHY=yes\n";
        let document = IniDocument::parse(raw.as_bytes()).unwrap();
        assert_eq!(debug(&document).healthy, Some(true));
    }

    #[test]
    fn only_exposes_valid_profile_checksum() {
        let raw = "[profile]\nCHECKSUM=not-hex\n";
        let document = IniDocument::parse(raw.as_bytes()).unwrap();
        assert_eq!(profile(&document).checksum, None);
    }

    #[test]
    fn reads_diagnostics_from_mock_nano_settings_file() {
        let bytes = include_bytes!("../../tests/fixtures/mock-nano/Settings.ini");
        let document = IniDocument::parse(bytes).unwrap();
        let parsed = debug(&document);

        assert_eq!(parsed.fault_reason.as_deref(), Some("none"));
        assert_eq!(parsed.runtime_mode.as_deref(), Some("usb-storage"));
        assert_eq!(parsed.state.as_deref(), Some("storage"));
        assert_eq!(parsed.power_mode.as_deref(), Some("USB"));
        assert_eq!(parsed.vin_voltage, Some(5.04));
        assert_eq!(parsed.health_bits, Some(0));
        assert_eq!(parsed.healthy, Some(true));
        assert_eq!(parsed.warning, Some(false));
        assert_eq!(parsed.critical, Some(false));
        assert!(parsed.checks.iter().all(|check| check.value == Some(true)));
    }

    #[test]
    fn derives_missing_diagnostics_from_aggregate_health() {
        let raw = "[debug]\nHEALTH_BITS=255\nHEALTHY=TRUE\n";
        let parsed = debug(&IniDocument::parse(raw.as_bytes()).unwrap());

        assert_eq!(parsed.warning, Some(false));
        assert_eq!(parsed.critical, Some(false));
        assert!(parsed.checks.iter().all(|check| check.value == Some(true)));
    }
}
