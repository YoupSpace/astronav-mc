use crate::{
    config,
    domain::*,
    error::{AppError, ErrorPayload, Result},
    flights, storage,
};
mod eject;
mod mounts;
pub mod serial_future;
pub mod watch;
use globset::Glob;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, OpenOptions},
    io::Write,
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::{Duration, SystemTime},
};

const RASPBERRY_PI_USB_VID: u16 = 0x2e8a;

pub trait FlightComputer: Send + Sync {
    fn device_info(&self) -> Result<DeviceInfo>;
    fn read_settings(&self) -> Result<SettingsDocument>;
    fn write_settings(
        &self,
        revision: &str,
        update: EditableSettings,
        recovery_dir: &Path,
    ) -> Result<SettingsDocument>;
    fn list_flights(&self) -> Result<Vec<FlightReference>>;
    fn load_flight(&self, flight: &FlightReference) -> Result<FlightData>;
    fn delete_flight(&self, flight: &FlightReference) -> Result<()>;
}
#[derive(Debug, Clone)]
pub struct AstroNavNanoFlightComputer {
    root: PathBuf,
    connection_id: String,
    serial: String,
}
impl AstroNavNanoFlightComputer {
    pub fn open(root: PathBuf) -> Result<Self> {
        tracing::debug!(mount = %root.display(), "probing mount for AstroNav Nano signature");
        let settings = exact_child(&root, "Settings.ini")?;
        tracing::debug!(mount = %root.display(), settings = %settings.display(), "found correctly cased Settings.ini");
        let bytes = fs::read(&settings).map_err(|e| AppError::read(&settings, e))?;
        tracing::debug!(mount = %root.display(), bytes = bytes.len(), "read Settings.ini");
        let ini = config::IniDocument::parse(&bytes)?;
        tracing::debug!(mount = %root.display(), "parsed Settings.ini");
        let magic = ini
            .get("profile", "MAGIC")
            .and_then(|value| u32::from_str_radix(value, 16).ok())
            .ok_or(AppError::InvalidSignature)?;
        if magic != 0x50455246 {
            tracing::warn!(mount = %root.display(), actual_magic = magic, "candidate has the wrong MAGIC value");
            return Err(AppError::InvalidSignature);
        }
        tracing::debug!(mount = %root.display(), magic, "validated Nano MAGIC");
        let version = ini
            .get("profile", "VERSION")
            .filter(|value| !value.is_empty())
            .ok_or_else(|| AppError::InvalidIni("missing profile VERSION".into()))?;
        tracing::debug!(mount = %root.display(), version, "read Nano firmware version");
        let serial = ini
            .get("profile", "SERIAL_NUMBER")
            .filter(|v| !v.is_empty() && v.len() <= 19)
            .ok_or_else(|| AppError::InvalidIni("missing or invalid SERIAL_NUMBER".into()))?
            .to_owned();
        for k in [
            "SETTINGS_FILE",
            "HOWTO_FILE",
            "WEBSITE_FILE",
            "LOG_DIRECTORY",
            "LOG_PATTERN",
        ] {
            if ini.get("files", k).is_none() {
                return Err(AppError::InvalidIni(format!("missing [files] {k}")));
            }
        }
        let connection_id = hex::encode(&Sha256::digest(format!("astronav-nano:{serial}"))[..12]);
        tracing::info!(mount = %root.display(), serial, connection_id, "validated AstroNav Nano");
        Ok(Self {
            root,
            connection_id,
            serial,
        })
    }
    pub fn connection_id(&self) -> &str {
        &self.connection_id
    }
    /// Reboots the Nano into its USB bootloader with a 1200-baud "touch".
    /// Waits for its drive to go away, so a touch that reached another board is reported.
    pub fn enter_bootloader(&self) -> Result<()> {
        let ports = serialport::available_ports().map_err(|error| {
            AppError::DeviceUpdate(format!("could not enumerate USB serial ports: {error}"))
        })?;
        let rp2350_ports: Vec<_> = ports
            .iter()
            .filter_map(|port| match &port.port_type {
                serialport::SerialPortType::UsbPort(info) if info.vid == RASPBERRY_PI_USB_VID => {
                    Some((port, info))
                }
                _ => None,
            })
            .collect();
        // Other USB serial devices (Arduinos, printers) react to a 1200-baud open too, so only
        // Raspberry Pi ports count: the one with the Nano's serial, or else the only one.
        let matching: Vec<_> = rp2350_ports
            .iter()
            .filter(|(_, info)| {
                info.serial_number
                    .as_deref()
                    .is_some_and(|serial| serial.eq_ignore_ascii_case(&self.serial))
            })
            .collect();
        let port = match (matching.as_slice(), rp2350_ports.as_slice()) {
            ([(port, _)], _) => port,
            ([], [(port, _)]) => port,
            ([], []) => {
                return Err(AppError::DeviceUpdate(
                    "the Nano's USB serial port was not found; reconnect the Nano and try again".into(),
                ))
            }
            _ => {
                return Err(AppError::DeviceUpdate(
                    "more than one Raspberry Pi USB device is connected; unplug the others and try again".into(),
                ))
            }
        };
        let touch = serialport::new(&port.port_name, 1200)
            .timeout(Duration::from_secs(2))
            .open()
            .map(drop)
            .map_err(|error| error.to_string());
        match &touch {
            Ok(()) => tracing::info!(port = %port.port_name, "requested RP2350 bootloader mode"),
            Err(error) => {
                tracing::warn!(port = %port.port_name, %error, "1200-baud touch reported an error; checking whether the Nano restarted")
            }
        }
        let wait = Duration::from_secs(if touch.is_ok() { 10 } else { 3 });
        confirm_reset(&self.root.join("Settings.ini"), touch, wait)
    }
    /// Flushes and ejects this Nano's drive so the firmware leaves USB mode and
    /// reloads Settings.ini.
    pub fn eject(&self) -> Result<()> {
        eject::eject(&self.root)
    }
    fn ini(&self) -> Result<config::IniDocument> {
        let p = exact_child(&self.root, "Settings.ini")?;
        let b = fs::read(&p).map_err(|e| AppError::read(&p, e))?;
        config::IniDocument::parse(&b)
    }
    fn settings_path(&self) -> Result<PathBuf> {
        let ini = self.ini()?;
        let name = ini
            .get("files", "SETTINGS_FILE")
            .ok_or_else(|| AppError::InvalidIni("missing SETTINGS_FILE".into()))?;
        safe_configured(&self.root, name, false)
    }
    fn logs(&self) -> Result<(PathBuf, globset::GlobMatcher)> {
        let ini = self.ini()?;
        let dir = safe_configured(
            &self.root,
            ini.get("files", "LOG_DIRECTORY")
                .ok_or(AppError::MissingLogDirectory)?,
            true,
        )?;
        if !dir.is_dir() {
            return Err(AppError::MissingLogDirectory);
        }
        let pat = ini
            .get("files", "LOG_PATTERN")
            .ok_or(AppError::MissingLogDirectory)?;
        if pat.contains(['/', '\\']) || pat.contains("..") {
            return Err(AppError::UnsafePath(pat.into()));
        }
        let matcher = Glob::new(pat)
            .map_err(|_| AppError::UnsafePath(pat.into()))?
            .compile_matcher();
        Ok((dir, matcher))
    }
    /// Lists matching log files as (id, filename, path) without parsing them.
    fn log_files(&self) -> Result<Vec<(String, String, PathBuf)>> {
        let (dir, matcher) = self.logs()?;
        let mut out = Vec::new();
        for entry in fs::read_dir(&dir).map_err(|e| AppError::read(&dir, e))? {
            let Ok(entry) = entry else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            if !matcher.is_match(&name) || !entry.file_type().map(|v| v.is_file()).unwrap_or(false)
            {
                continue;
            }
            // Every Nano has the same file names, so the ID also says which Nano it is.
            let id = hex::encode(&Sha256::digest(format!("{}/{name}", self.serial))[..12]);
            out.push((id, name, entry.path()));
        }
        Ok(out)
    }
    /// Resolves a flight id to its log file without parsing every log on the device.
    pub fn find_flight(&self, id: &str) -> Result<FlightReference> {
        let (id, source_filename, _) = self
            .log_files()?
            .into_iter()
            .find(|(candidate, _, _)| candidate == id)
            .ok_or(AppError::NotFound)?;
        Ok(FlightReference {
            id,
            source_filename,
            device_serial: Some(self.serial.clone()),
            analysis: None,
            error: None,
            library_flight_id: None,
            content_hash: None,
        })
    }
    pub fn source_path(&self, flight: &FlightReference) -> Result<PathBuf> {
        let (dir, matcher) = self.logs()?;
        if !matcher.is_match(&flight.source_filename) {
            return Err(AppError::NotFound);
        }
        safe_configured(&dir, &flight.source_filename, false)
    }
}
impl FlightComputer for AstroNavNanoFlightComputer {
    fn device_info(&self) -> Result<DeviceInfo> {
        let (_, s, _) = config::load(&self.settings_path()?)?;
        let health = if s.debug.critical == Some(true) {
            HealthStatus::Critical
        } else if s.debug.warning == Some(true) {
            HealthStatus::Warning
        } else if s.debug.healthy == Some(true) {
            HealthStatus::Healthy
        } else {
            HealthStatus::Unknown
        };
        Ok(DeviceInfo {
            connection_id: self.connection_id.clone(),
            model: "AstroNav Nano".into(),
            mount_label: self.mount_label(),
            profile: s.profile,
            debug: s.debug,
            health,
        })
    }
    fn read_settings(&self) -> Result<SettingsDocument> {
        let (_, s, _) = config::load(&self.settings_path()?)?;
        Ok(s)
    }
    fn write_settings(
        &self,
        revision: &str,
        update: EditableSettings,
        recovery_dir: &Path,
    ) -> Result<SettingsDocument> {
        // Device operations may overlap, so without this two saves of the same
        // revision would both pass the check and the second would silently win.
        let _write = SETTINGS_WRITE
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let path = self.settings_path()?;
        let (doc, current, bytes) = config::load(&path)?;
        let update = config::validate(&doc, update)?;
        if current.revision != revision {
            return Err(AppError::SettingsConflict);
        }
        write_recovery_backup(recovery_dir, &self.serial, &bytes)?;
        let output = doc.replace(&config::persisted(&update))?;
        let tmp = path.with_extension(format!("tmp-{}", uuid::Uuid::new_v4()));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| AppError::Write(e.to_string()))?;
        let written = file
            .write_all(output.as_bytes())
            .and_then(|_| file.sync_all());
        drop(file);
        if let Err(e) = written {
            let _ = fs::remove_file(&tmp);
            return Err(AppError::Write(e.to_string()));
        }
        if let Err(e) = storage::replace_file(&tmp, &path) {
            let _ = fs::remove_file(&tmp);
            return Err(AppError::Write(e.to_string()));
        }
        let (_, saved, _) = config::load(&path)?;
        if saved.settings != update {
            return Err(AppError::SaveVerification);
        }
        Ok(saved)
    }
    fn list_flights(&self) -> Result<Vec<FlightReference>> {
        let files = self.log_files()?;
        let mut cache = ANALYSIS_CACHE
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let cache = cache.get_or_insert_with(HashMap::new);
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for (id, name, path) in files {
            let key = cache_key(&path);
            let cached = key.as_ref().and_then(|k| cache.get(k)).cloned();
            let entry = cached.unwrap_or_else(|| {
                let entry = analyze_log(&path);
                // A read failure (content_hash None) is retried on the next listing.
                if let (Some(k), true) = (&key, entry.content_hash.is_some()) {
                    cache.insert(k.clone(), entry.clone());
                }
                entry
            });
            if let Some(k) = key {
                seen.insert(k);
            }
            let (analysis, error) = match entry.result {
                Ok(analysis) => (Some(analysis), None),
                Err(error) => (None, Some(error)),
            };
            out.push(FlightReference {
                id,
                source_filename: name,
                device_serial: Some(self.serial.clone()),
                analysis,
                error,
                library_flight_id: None,
                content_hash: entry.content_hash,
            });
        }
        // Keep the cache bounded: forget logs that were deleted or changed, but leave
        // entries for other devices' log folders alone.
        if let Ok((dir, _)) = self.logs() {
            cache.retain(|key, _| seen.contains(key) || !key.path.starts_with(&dir));
        }
        if cache.len() > MAX_CACHED_ANALYSES {
            cache.retain(|key, _| seen.contains(key));
        }
        out.sort_by(|a, b| b.source_filename.cmp(&a.source_filename));
        Ok(out)
    }
    fn load_flight(&self, flight: &FlightReference) -> Result<FlightData> {
        flights::parse(&self.source_path(flight)?)
    }
    fn delete_flight(&self, flight: &FlightReference) -> Result<()> {
        fs::remove_file(self.source_path(flight)?).map_err(|e| AppError::Write(e.to_string()))
    }
}
/// Serializes load, revision check and write of Settings.ini across devices.
static SETTINGS_WRITE: Mutex<()> = Mutex::new(());
/// Identifies one version of a log file: any change to its size or modified time
/// invalidates the cached analysis.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct LogCacheKey {
    path: PathBuf,
    size: u64,
    modified: Option<SystemTime>,
}
#[derive(Debug, Clone)]
struct LogAnalysis {
    result: std::result::Result<FlightAnalysis, ErrorPayload>,
    content_hash: Option<String>,
}
const MAX_CACHED_ANALYSES: usize = 4096;
/// Parsing every CSV on each listing is slow on USB mass storage, so analyses of
/// unchanged files (including failures) are reused for the life of the process.
static ANALYSIS_CACHE: Mutex<Option<HashMap<LogCacheKey, LogAnalysis>>> = Mutex::new(None);
fn cache_key(path: &Path) -> Option<LogCacheKey> {
    let metadata = fs::metadata(path).ok()?;
    Some(LogCacheKey {
        path: fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()),
        size: metadata.len(),
        modified: metadata.modified().ok(),
    })
}
/// Parses a log and hashes it the same way the library does, reading it only once.
fn analyze_log(path: &Path) -> LogAnalysis {
    let bytes = match fs::metadata(path) {
        Ok(meta) if meta.len() <= flights::MAX_BYTES => fs::read(path),
        // Oversized or unreadable: let the parser produce its usual error.
        _ => {
            return LogAnalysis {
                result: flights::parse(path)
                    .map(|f| f.analysis)
                    .map_err(AppError::payload),
                content_hash: None,
            };
        }
    };
    match bytes {
        Ok(bytes) => LogAnalysis {
            content_hash: Some(storage::hash_bytes(&bytes)),
            result: flights::parse_reader(bytes.as_slice())
                .map(|f| f.analysis)
                .map_err(AppError::payload),
        },
        Err(e) => LogAnalysis {
            result: Err(AppError::read(path, e).payload()),
            content_hash: None,
        },
    }
}
/// Saves the pre-write Settings.ini, never overwriting an earlier backup.
fn write_recovery_backup(recovery_dir: &Path, serial: &str, bytes: &[u8]) -> Result<PathBuf> {
    fs::create_dir_all(recovery_dir).map_err(|e| AppError::Storage(e.to_string()))?;
    let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%S%3f");
    for attempt in 0..1000u32 {
        let name = if attempt == 0 {
            format!("settings-{serial}-{stamp}.ini")
        } else {
            format!("settings-{serial}-{stamp}-{attempt}.ini")
        };
        let path = recovery_dir.join(name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                return file
                    .write_all(bytes)
                    .and_then(|_| file.sync_all())
                    .map(|_| path)
                    .map_err(|e| AppError::Storage(e.to_string()));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(AppError::Storage(e.to_string())),
        }
    }
    Err(AppError::Storage(
        "could not choose a unique settings backup name".into(),
    ))
}
impl AstroNavNanoFlightComputer {
    fn mount_label(&self) -> String {
        self.root
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .filter(|name| name != "mock-nano")
            .unwrap_or_else(|| "AstroNav Nano".into())
    }
}
fn exact_child(root: &Path, name: &str) -> Result<PathBuf> {
    let entries = fs::read_dir(root).map_err(|e| AppError::read(root, e))?;
    for e in entries.flatten() {
        if e.file_name().to_string_lossy() == name {
            return Ok(e.path());
        }
    }
    Err(AppError::DeviceNotFound)
}
fn safe_configured(root: &Path, value: &str, _is_dir: bool) -> Result<PathBuf> {
    let relative = value.trim_start_matches(['/', '\\']);
    let p = Path::new(relative);
    if relative.is_empty() || p.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err(AppError::UnsafePath(value.into()));
    }
    let root_c = fs::canonicalize(root).map_err(|e| AppError::read(root, e))?;
    let mut joined = root_c.clone();
    for component in p.components() {
        let Component::Normal(name) = component else {
            unreachable!()
        };
        let exact = fs::read_dir(&joined).ok().and_then(|entries| {
            entries
                .flatten()
                .find(|entry| entry.file_name() == name)
                .map(|entry| entry.path())
        });
        if let Some(path) = exact {
            joined = path;
        } else {
            let requested = joined.join(name);
            if requested.exists() {
                return Err(AppError::UnsafePath(format!(
                    "incorrect filename casing: {value}"
                )));
            }
            joined = requested;
        }
    }
    let candidate = if joined.exists() {
        fs::canonicalize(&joined).map_err(|e| AppError::read(&joined, e))?
    } else {
        joined.clone()
    };
    if !candidate.starts_with(&root_c) {
        return Err(AppError::UnsafePath(value.into()));
    }
    Ok(candidate)
}
/// Network and optical drives can block for seconds when they are disconnected
/// or empty, and an AstroNav Nano is never one of them.
#[cfg(windows)]
fn probe_allowed(mount: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    let root: Vec<u16> = mount.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: root is a NUL-terminated UTF-16 string that outlives the call.
    let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
    matches!(kind, DRIVE_REMOVABLE | DRIVE_FIXED)
}
#[cfg(not(windows))]
fn probe_allowed(_mount: &Path) -> bool {
    true
}
/// Lists drive roots from the same bitmask the volume watcher observes, so every
/// change that triggers a refresh is also visible to discovery.
#[cfg(windows)]
fn mount_points() -> Vec<PathBuf> {
    let mask = watch::mounted_drives();
    (0..26u8)
        .filter(|bit| mask & (1 << bit) != 0)
        .map(|bit| PathBuf::from(format!("{}:\\", (b'A' + bit) as char)))
        .collect()
}
/// Lists the same volumes the watcher observes. Network and FUSE mounts are
/// already excluded, so every listed mount is safe to probe.
#[cfg(target_os = "linux")]
fn mount_points() -> Vec<PathBuf> {
    mounts::removable_mounts()
}
#[cfg(not(any(windows, target_os = "linux")))]
fn mount_points() -> Vec<PathBuf> {
    sysinfo::Disks::new_with_refreshed_list()
        .list()
        .iter()
        .map(|disk| disk.mount_point().to_path_buf())
        .collect()
}
/// The Nano can restart while Windows still configures the port, so a touch that worked
/// can report an error. That error only counts when the drive stays.
fn confirm_reset(
    settings: &Path,
    touch: std::result::Result<(), String>,
    wait: Duration,
) -> Result<()> {
    let deadline = std::time::Instant::now() + wait;
    while settings.exists() {
        if std::time::Instant::now() >= deadline {
            return Err(AppError::DeviceUpdate(match touch {
                Ok(()) => "the Nano did not restart into its bootloader".into(),
                Err(error) => format!("could not reset the Nano into its bootloader: {error}"),
            }));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Ok(())
}
/// RP2350 bootloader volumes that are mounted right now.
pub fn bootloader_volumes() -> Vec<PathBuf> {
    mount_points()
        .into_iter()
        .filter(|mount| {
            fs::read_to_string(mount.join("INFO_UF2.TXT"))
                .is_ok_and(|info| info.to_ascii_uppercase().contains("RP2350"))
        })
        .collect()
}
/// Copies a verified UF2 image to the bootloader volume that appeared after the reset.
pub fn flash_firmware(firmware: &[u8]) -> Result<()> {
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    let mount = loop {
        let mut appeared = bootloader_volumes();
        match appeared.len() {
            1 => break appeared.remove(0),
            0 if std::time::Instant::now() < deadline => std::thread::sleep(Duration::from_millis(250)),
            0 => return Err(AppError::DeviceUpdate("the RP2350 bootloader volume did not appear".into())),
            _ => {
                return Err(AppError::DeviceUpdate(
                    "more than one RP2350 bootloader volume appeared; unplug the other boards and try again".into(),
                ))
            }
        }
    };
    write_uf2(&mount, firmware)
}
/// Flashes the only RP2350 bootloader volume, for a Nano that was left in
/// BOOTSEL mode by an earlier attempt and no longer shows up as a flight computer.
pub fn recover_firmware(firmware: &[u8]) -> Result<()> {
    match bootloader_volumes().as_slice() {
        [mount] => write_uf2(mount, firmware),
        [] => Err(AppError::DeviceUpdate(
            "no RP2350 bootloader volume was found; reconnect the Nano and try again".into(),
        )),
        _ => Err(AppError::DeviceUpdate(
            "more than one RP2350 bootloader volume is mounted; unplug the other boards and try again".into(),
        )),
    }
}
fn write_uf2(mount: &Path, firmware: &[u8]) -> Result<()> {
    let destination = mount.join("ASTRONAV.UF2");
    let mut file = fs::File::create(&destination).map_err(|error| {
        AppError::DeviceUpdate(format!("could not open the bootloader volume: {error}"))
    })?;
    file.write_all(firmware).map_err(|error| {
        AppError::DeviceUpdate(format!(
            "could not copy firmware to the bootloader: {error}"
        ))
    })?;
    if let Err(error) = file.sync_all() {
        // The bootloader reboots once it has every block, so the final flush can fail after a
        // complete write. Only a volume that then disappears counts as success.
        let info = mount.join("INFO_UF2.TXT");
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while info.exists() {
            if std::time::Instant::now() >= deadline {
                return Err(AppError::DeviceUpdate(format!(
                    "could not copy firmware to the bootloader: {error}"
                )));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        tracing::warn!(mount = %mount.display(), %error, "bootloader rebooted before the firmware flush completed");
    }
    drop(file);
    tracing::info!(mount = %mount.display(), bytes = firmware.len(), "device firmware copied to RP2350 bootloader");
    Ok(())
}
pub fn discover(mock: Option<&Path>) -> Vec<Result<AstroNavNanoFlightComputer>> {
    if let Some(p) = mock {
        tracing::info!(path = %p.display(), "discovery using configured mock Nano path");
        let result = AstroNavNanoFlightComputer::open(p.to_path_buf());
        if let Err(error) = &result {
            tracing::error!(path = %p.display(), code = error.code(), error = %error, "mock Nano validation failed");
        }
        return vec![result];
    }
    let mounts = mount_points();
    tracing::debug!(mount_count = mounts.len(), "listed mounted volumes");
    let mut candidates = Vec::new();
    for mount in mounts {
        if !probe_allowed(&mount) {
            tracing::debug!(mount = %mount.display(), "skipped network, optical, or unavailable drive");
            continue;
        }
        // Windows sometimes reports USB mass-storage media as fixed. Probing only the
        // mount root for an exactly cased manifest is cheap and avoids missing that case.
        match AstroNavNanoFlightComputer::open(mount.clone()) {
            Ok(device) => candidates.push(Ok(device)),
            Err(AppError::DeviceNotFound) => tracing::debug!(
                mount = %mount.display(),
                "rejected mount: correctly cased Settings.ini was not found"
            ),
            Err(error) => {
                tracing::warn!(
                    mount = %mount.display(),
                    code = error.code(),
                    error = %error,
                    "rejected Nano candidate"
                );
                candidates.push(Err(error));
            }
        }
    }
    tracing::debug!(
        candidate_count = candidates.len(),
        "discovery pass complete"
    );
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;
    const VANISHED: &str = "A device which does not exist was specified.";
    #[test]
    fn a_touch_error_is_ignored_when_the_nano_restarted() {
        let dir = tempfile::tempdir().unwrap();
        let settings = dir.path().join("Settings.ini");
        fs::write(&settings, "x").unwrap();
        let drive = settings.clone();
        let restart = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            fs::remove_file(drive).unwrap();
        });
        assert!(confirm_reset(&settings, Err(VANISHED.into()), Duration::from_secs(5)).is_ok());
        restart.join().unwrap();
    }
    #[test]
    fn a_touch_error_is_reported_when_the_nano_stayed() {
        let dir = tempfile::tempdir().unwrap();
        let settings = dir.path().join("Settings.ini");
        fs::write(&settings, "x").unwrap();
        let error =
            confirm_reset(&settings, Err("Access is denied.".into()), Duration::ZERO).unwrap_err();
        assert!(error.to_string().contains("Access is denied."));
        let error = confirm_reset(&settings, Ok(()), Duration::ZERO).unwrap_err();
        assert!(error.to_string().contains("did not restart"));
    }
    #[test]
    fn find_flight_resolves_ids_without_parsing() {
        let device =
            AstroNavNanoFlightComputer::open(PathBuf::from("tests/fixtures/mock-nano")).unwrap();
        let listed = device.list_flights().unwrap();
        let first = listed.first().unwrap();
        let found = device.find_flight(&first.id).unwrap();
        assert_eq!(found.source_filename, first.source_filename);
        assert!(found.analysis.is_none());
        assert!(matches!(
            device.find_flight("unknown"),
            Err(AppError::NotFound)
        ));
    }
    #[test]
    fn flight_ids_of_one_nano_do_not_match_logs_on_another() {
        let (_guard, device) = mock_copy();
        let id = device.list_flights().unwrap().remove(0).id;
        let settings = device.root.join("Settings.ini");
        let other = fs::read_to_string(&settings)
            .unwrap()
            .replace("AN-90GJX95L", "AN-OTHER");
        fs::write(&settings, other).unwrap();
        let other = AstroNavNanoFlightComputer::open(device.root.clone()).unwrap();
        assert!(matches!(other.find_flight(&id), Err(AppError::NotFound)));
    }
    fn mock_copy() -> (tempfile::TempDir, AstroNavNanoFlightComputer) {
        let dir = tempfile::tempdir().unwrap();
        let fixture = Path::new("tests/fixtures/mock-nano");
        for name in ["Settings.ini", "Howto.txt", "Website.url"] {
            fs::copy(fixture.join(name), dir.path().join(name)).unwrap();
        }
        fs::create_dir(dir.path().join("logs")).unwrap();
        fs::copy(
            fixture.join("logs/Flight_00000001.csv"),
            dir.path().join("logs/Flight_00000001.csv"),
        )
        .unwrap();
        let device = AstroNavNanoFlightComputer::open(dir.path().to_path_buf()).unwrap();
        (dir, device)
    }
    #[test]
    fn listing_reuses_cached_analysis_until_the_file_changes() {
        let (dir, device) = mock_copy();
        let log = dir.path().join("logs/Flight_00000001.csv");
        let first = device.list_flights().unwrap();
        assert!(first[0].analysis.is_some());
        let hash = first[0].content_hash.clone().unwrap();
        assert_eq!(hash, storage::hash_bytes(&fs::read(&log).unwrap()));
        let key = cache_key(&log).unwrap();
        assert!(
            ANALYSIS_CACHE
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .contains_key(&key)
        );
        // A changed file (different size) is re-parsed, and the error is cached too.
        fs::write(&log, b"not,a,flight\n").unwrap();
        let second = device.list_flights().unwrap();
        assert!(second[0].analysis.is_none() && second[0].error.is_some());
        assert_ne!(second[0].content_hash.as_deref(), Some(hash.as_str()));
        let cache = ANALYSIS_CACHE.lock().unwrap();
        let cache = cache.as_ref().unwrap();
        assert!(!cache.contains_key(&key));
        assert!(
            cache
                .get(&cache_key(&log).unwrap())
                .unwrap()
                .result
                .is_err()
        );
    }
    #[test]
    fn concurrent_saves_of_one_revision_conflict_instead_of_overwriting() {
        let (_dir, device) = mock_copy();
        let recovery = tempfile::tempdir().unwrap();
        let current = device.read_settings().unwrap();
        let barrier = std::sync::Barrier::new(2);
        let results: Vec<_> = std::thread::scope(|scope| {
            [1.5, 2.5]
                .map(|g| {
                    let (device, current, barrier, recovery) =
                        (&device, &current, &barrier, recovery.path());
                    scope.spawn(move || {
                        let mut update = current.settings.clone();
                        update.launch_threshold_g = Some(g);
                        barrier.wait();
                        device.write_settings(&current.revision, update, recovery)
                    })
                })
                .map(|handle| handle.join().unwrap())
                .into()
        });
        let saved: Vec<_> = results.iter().filter_map(|r| r.as_ref().ok()).collect();
        assert_eq!(saved.len(), 1);
        assert!(
            results
                .iter()
                .any(|r| matches!(r, Err(AppError::SettingsConflict)))
        );
        assert_eq!(device.read_settings().unwrap().settings, saved[0].settings);
    }
    #[test]
    fn recovery_backups_never_overwrite_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let a = write_recovery_backup(dir.path(), "AN-1", b"first").unwrap();
        let b = write_recovery_backup(dir.path(), "AN-1", b"second").unwrap();
        assert_ne!(a, b);
        assert_eq!(fs::read(a).unwrap(), b"first");
        assert_eq!(fs::read(b).unwrap(), b"second");
    }
    #[test]
    fn traversal() {
        let d = tempfile::tempdir().unwrap();
        assert!(safe_configured(d.path(), "../x", false).is_err());
        assert!(safe_configured(d.path(), "/logs", false).is_ok())
    }
}
