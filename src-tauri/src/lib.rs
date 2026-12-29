mod busy;
mod config;
mod devices;
mod discord;
mod domain;
mod error;
mod firmware;
mod flights;
mod storage;
mod updates;
mod video;
use busy::BusyTracker;
use devices::{AstroNavNanoFlightComputer, FlightComputer};
use domain::*;
use error::{AppError, Result};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use storage::FlightLibrary;
use tauri::{Manager, State};
use tracing_subscriber::prelude::*;

pub(crate) struct AppState {
    mock: Option<PathBuf>,
    selected: Mutex<Option<String>>,
    library: FlightLibrary,
    recovery: PathBuf,
    pub(crate) busy: Arc<BusyTracker>,
    pub(crate) pending_update: Mutex<Option<tauri_plugin_updater::Update>>,
    _log_guard: tracing_appender::non_blocking::WorkerGuard,
}
fn devices(state: &AppState) -> Vec<Result<AstroNavNanoFlightComputer>> {
    tracing::debug!(mock_path = ?state.mock, "starting Nano discovery pass");
    devices::discover(state.mock.as_deref())
}
fn selected(state: &AppState) -> Result<AstroNavNanoFlightComputer> {
    let valid: Vec<_> = devices(state).into_iter().filter_map(|v| v.ok()).collect();
    if valid.is_empty() {
        return Err(AppError::DeviceNotFound);
    }
    let chosen = state
        .selected
        .lock()
        .map_err(|_| AppError::Read("device state lock failed".into()))?
        .clone();
    if let Some(id) = chosen {
        if let Some(index) = valid.iter().position(|d| d.connection_id() == id) {
            return Ok(valid.into_iter().nth(index).unwrap());
        }
        // The selected device was unplugged. Forget it so a reconnected or
        // different Nano is picked up instead of reporting a stale selection.
        tracing::info!(connection_id = %id, "selected device is no longer connected");
        *state
            .selected
            .lock()
            .map_err(|_| AppError::Read("device state lock failed".into()))? = None;
    }
    if valid.len() > 1 {
        Err(AppError::MultipleDevices)
    } else {
        Ok(valid.into_iter().next().unwrap())
    }
}
#[tauri::command]
async fn scan_devices(state: State<'_, AppState>) -> Result<Vec<DeviceInfo>> {
    let mut valid = Vec::new();
    for candidate in devices(&state) {
        match candidate {
            Ok(device) => match device.device_info() {
                Ok(info) => {
                    tracing::debug!(
                        connection_id = %info.connection_id,
                        model = %info.model,
                        serial = ?info.profile.serial_number,
                        runtime_mode = ?info.debug.runtime_mode,
                        state = ?info.debug.state,
                        health = ?info.health,
                        vin_voltage = ?info.debug.vin_voltage,
                        log_count = ?info.profile.log_count,
                        "device information loaded for frontend"
                    );
                    valid.push(info);
                }
                Err(error) => {
                    tracing::warn!(code = error.code(), error = %error, "validated device could not provide current information")
                }
            },
            Err(error) => {
                tracing::debug!(code = error.code(), error = %error, "candidate rejection returned to discovery service")
            }
        }
    }
    tracing::info!(
        valid_device_count = valid.len(),
        "frontend device scan completed"
    );
    Ok(valid)
}
#[tauri::command]
fn frontend_log(level: String, message: String, details: Option<String>) {
    let message: String = message.chars().take(2_000).collect();
    let details: Option<String> = details.map(|value| value.chars().take(8_000).collect());
    match level.as_str() {
        "error" => {
            tracing::error!(frontend = true, message = %message, details = ?details, "frontend diagnostic")
        }
        "warn" => {
            tracing::warn!(frontend = true, message = %message, details = ?details, "frontend diagnostic")
        }
        _ => {
            tracing::info!(frontend = true, message = %message, details = ?details, "frontend diagnostic")
        }
    }
}
#[tauri::command]
async fn select_device(state: State<'_, AppState>, connection_id: String) -> Result<DeviceInfo> {
    let d = devices(&state)
        .into_iter()
        .filter_map(|d| d.ok())
        .find(|d| d.connection_id() == connection_id)
        .ok_or(AppError::NotFound)?;
    *state
        .selected
        .lock()
        .map_err(|_| AppError::Read("device state lock failed".into()))? = Some(connection_id);
    d.device_info()
}
#[tauri::command]
async fn get_device(state: State<'_, AppState>) -> Result<DeviceInfo> {
    tracing::debug!(command = "get_device", "frontend command invoked");
    let info = selected(&state)?.device_info()?;
    tracing::debug!(
        command = "get_device",
        serial = ?info.profile.serial_number,
        runtime_mode = ?info.debug.runtime_mode,
        state = ?info.debug.state,
        health = ?info.health,
        "frontend command completed"
    );
    Ok(info)
}
#[tauri::command]
async fn check_device_firmware() -> Result<Option<String>> {
    firmware::latest_version().await
}
#[tauri::command]
async fn update_device_firmware(
    state: State<'_, AppState>,
    connection_id: String,
    version: String,
) -> Result<()> {
    let _busy = state.busy.begin_flash()?;
    let mock = state.mock.clone();
    if find_device(mock.as_deref(), &connection_id).is_none() {
        return Err(AppError::DeviceNotFound);
    }
    // Download and verify first: a failure here leaves the Nano untouched.
    let image = firmware::download(&version).await?;
    tauri::async_runtime::spawn_blocking(move || {
        // Bootloader drives carry no Nano serial, so another board there could get the firmware.
        if !devices::bootloader_volumes().is_empty() {
            return Err(AppError::DeviceUpdate(
                "another Raspberry Pi board is in BOOTSEL mode; unplug it and try again".into(),
            ));
        }
        // During the download the Nano can leave, so the reset would reach another board, or move to another drive.
        let device =
            find_device(mock.as_deref(), &connection_id).ok_or(AppError::DeviceNotFound)?;
        device.enter_bootloader()?;
        devices::flash_firmware(&image).map_err(|error| match error {
            AppError::DeviceUpdate(reason)
                if find_device(mock.as_deref(), &connection_id).is_none() =>
            {
                AppError::DeviceInBootloader(reason)
            }
            other => other,
        })
    })
    .await
    .map_err(|error| AppError::DeviceUpdate(format!("firmware worker failed: {error}")))?
}
/// This Nano while it is mounted as a flight computer, so not while it is in BOOTSEL mode.
fn find_device(mock: Option<&Path>, connection_id: &str) -> Option<AstroNavNanoFlightComputer> {
    devices::discover(mock)
        .into_iter()
        .flatten()
        .find(|device| device.connection_id() == connection_id)
}
/// Finishes an update for a Nano an earlier attempt left in BOOTSEL mode.
#[tauri::command]
async fn recover_device_firmware(
    state: State<'_, AppState>,
    connection_id: String,
    version: String,
) -> Result<()> {
    let _busy = state.busy.begin_flash()?;
    let image = firmware::download(&version).await?;
    let mock = state.mock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if find_device(mock.as_deref(), &connection_id).is_some() {
            return Err(AppError::DeviceUpdate(
                "the Nano is no longer in BOOTSEL mode; reconnect it and start the update again"
                    .into(),
            ));
        }
        devices::recover_firmware(&image)
    })
    .await
    .map_err(|error| AppError::DeviceUpdate(format!("firmware worker failed: {error}")))?
}
/// Safely ejects the Nano so it applies edited settings; the volume watcher
/// reports the drive going away.
#[tauri::command]
async fn eject_device(state: State<'_, AppState>, connection_id: String) -> Result<()> {
    if state.mock.is_some() {
        return Err(AppError::Eject(
            "the development mock Nano is a folder, not a drive".into(),
        ));
    }
    let busy = Arc::clone(&state.busy);
    // Waiting for running reads blocks, so the whole eject runs off the async runtime.
    tauri::async_runtime::spawn_blocking(move || {
        let _busy = busy.begin_eject()?;
        let device = devices::discover(None)
            .into_iter()
            .filter_map(|candidate| candidate.ok())
            .find(|candidate| candidate.connection_id() == connection_id)
            .ok_or(AppError::DeviceNotFound)?;
        device.eject()
    })
    .await
    .map_err(|error| AppError::Eject(format!("eject worker failed: {error}")))?
}
#[tauri::command]
async fn read_settings(state: State<'_, AppState>) -> Result<SettingsDocument> {
    tracing::debug!(command = "read_settings", "frontend command invoked");
    let _read = state.busy.begin_read()?;
    let document = selected(&state)?.read_settings()?;
    let unset_count = [
        document.settings.estimated_height_m,
        document.settings.height_margin_m,
        document.settings.estimated_speed_mps,
        document.settings.speed_margin_mps,
        document.settings.launch_threshold_g,
        document.settings.min_pyro_fire_height_m,
    ]
    .iter()
    .filter(|value| value.is_none())
    .count();
    tracing::debug!(command = "read_settings", unset_count, revision = %document.revision, "frontend command completed");
    Ok(document)
}
#[tauri::command]
async fn write_settings(
    state: State<'_, AppState>,
    revision: String,
    update: EditableSettings,
) -> Result<SettingsDocument> {
    let _busy = state.busy.begin_operation()?;
    selected(&state)?.write_settings(&revision, update, &state.recovery)
}
#[tauri::command]
async fn list_device_flights(state: State<'_, AppState>) -> Result<Vec<FlightReference>> {
    tracing::debug!(command = "list_device_flights", "frontend command invoked");
    let _read = state.busy.begin_read()?;
    let d = selected(&state)?;
    let mut rows = d.list_flights()?;
    let local = state.library.list()?;
    link_imports(&mut rows, &local);
    tracing::debug!(
        command = "list_device_flights",
        flight_count = rows.len(),
        "frontend command completed"
    );
    Ok(rows)
}
/// A device log counts as imported only when the library holds the same file content,
/// matching the import dedupe rule (serial + filename + content hash).
fn link_imports(rows: &mut [FlightReference], local: &[LibraryMetadata]) {
    for r in rows {
        r.library_flight_id = r.content_hash.as_deref().and_then(|hash| {
            local
                .iter()
                .find(|m| {
                    m.device_serial == r.device_serial
                        && m.source_filename == r.source_filename
                        && m.content_hash == hash
                })
                .map(|m| m.flight_id.clone())
        })
    }
}
fn find_device_flight(d: &AstroNavNanoFlightComputer, id: &str) -> Result<FlightReference> {
    d.find_flight(id)
}
#[tauri::command]
async fn import_device_flight(
    state: State<'_, AppState>,
    flight_id: String,
) -> Result<LibraryMetadata> {
    let _busy = state.busy.begin_operation()?;
    let d = selected(&state)?;
    let r = find_device_flight(&d, &flight_id)?;
    state.library.import(
        &d.source_path(&r)?,
        r.device_serial.clone(),
        r.source_filename,
    )
}
#[tauri::command]
async fn open_device_flight(
    state: State<'_, AppState>,
    flight_id: String,
    limit: Option<usize>,
) -> Result<FlightData> {
    let _read = state.busy.begin_read()?;
    let d = selected(&state)?;
    let r = find_device_flight(&d, &flight_id)?;
    let mut f = d.load_flight(&r)?;
    if limit != Some(0) {
        f.samples = flights::downsample(&f.samples, limit.unwrap_or(10000).clamp(100, 50000));
    }
    Ok(f)
}
#[tauri::command]
async fn export_device_flight(
    state: State<'_, AppState>,
    flight_id: String,
    destination: String,
) -> Result<()> {
    let _busy = state.busy.begin_operation()?;
    let device = selected(&state)?;
    let flight = find_device_flight(&device, &flight_id)?;
    let source = device.source_path(&flight)?;
    // Opening the source is a device read; everything after is a local write.
    storage::copy_sync_with(&source, Path::new(&destination), AppError::read)
}
#[tauri::command]
async fn delete_device_flight(state: State<'_, AppState>, flight_id: String) -> Result<()> {
    let _busy = state.busy.begin_operation()?;
    let device = selected(&state)?;
    let flight = find_device_flight(&device, &flight_id)?;
    device.delete_flight(&flight)
}
#[tauri::command]
async fn list_library_flights(state: State<'_, AppState>) -> Result<Vec<LibraryMetadata>> {
    state.library.list()
}
#[tauri::command]
async fn open_library_flight(
    state: State<'_, AppState>,
    flight_id: String,
    limit: Option<usize>,
) -> Result<FlightData> {
    let mut f = state.library.load(&flight_id)?;
    if limit != Some(0) {
        f.samples = flights::downsample(&f.samples, limit.unwrap_or(10000).clamp(100, 50000));
    }
    Ok(f)
}
#[tauri::command]
async fn delete_library_flight(state: State<'_, AppState>, flight_id: String) -> Result<()> {
    let _busy = state.busy.begin_operation()?;
    state.library.delete(&flight_id)
}
#[tauri::command]
async fn set_example_flights(state: State<'_, AppState>, shown: bool) -> Result<()> {
    let _busy = state.busy.begin_operation()?;
    state.library.set_examples(shown)
}
#[tauri::command]
async fn export_library_flight(
    state: State<'_, AppState>,
    flight_id: String,
    destination: String,
) -> Result<()> {
    let _busy = state.busy.begin_operation()?;
    state.library.export(&flight_id, Path::new(&destination))
}
// The export runs in steps because the app renders the overlay frames with the preview's
// canvas code: begin, upload the frames, finish.
#[tauri::command]
async fn begin_overlay_export(input: String, output: String) -> Result<video::OverlayVideoInfo> {
    tauri::async_runtime::spawn_blocking(move || {
        video::begin_overlay_export(&PathBuf::from(input), &PathBuf::from(output))
    })
    .await
    .map_err(|error| AppError::VideoExport(format!("Video export worker stopped: {error}")))?
}
/// Receives one overlay frame as the raw PNG body, with its index in the `x-frame-index` header.
#[tauri::command]
async fn write_overlay_frame(request: tauri::ipc::Request<'_>) -> Result<()> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err(AppError::VideoExport(
            "Overlay frame must be sent as raw bytes".into(),
        ));
    };
    let index = request
        .headers()
        .get("x-frame-index")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| AppError::VideoExport("Overlay frame index is missing".into()))?;
    video::write_overlay_frame(index, png)
}
#[tauri::command]
fn abort_overlay_export() -> Result<()> {
    video::abort_overlay_export();
    Ok(())
}
#[tauri::command]
async fn finish_overlay_export(
    state: State<'_, AppState>,
    segments: Vec<video::OverlaySegment>,
    progress: tauri::ipc::Channel<video::ExportProgress>,
) -> Result<()> {
    let _busy = match state.busy.begin_operation() {
        Ok(busy) => busy,
        Err(error) => {
            video::abort_overlay_export();
            return Err(error);
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        video::finish_overlay_export(&segments, Some(progress))
    })
    .await
    .map_err(|error| AppError::VideoExport(format!("Video export worker stopped: {error}")))?
}
#[tauri::command]
fn cancel_overlay_export() -> Result<()> {
    video::cancel_export();
    Ok(())
}
#[tauri::command]
fn overlay_export_active() -> Result<bool> {
    Ok(video::export_active())
}
/// Returns the file the webview should play: the original, or an H.264 copy when it cannot
/// decode the source codec. The static asset scope is empty, so only files granted here load.
#[tauri::command]
async fn allow_video_file(app: tauri::AppHandle, path: String) -> Result<String> {
    const VIDEO_EXTENSIONS: [&str; 7] = ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts"];
    let path = PathBuf::from(path);
    let is_video = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            VIDEO_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str())
        });
    if !is_video {
        return Err(AppError::UnsafePath(path.display().to_string()));
    }
    if !path.is_file() {
        return Err(AppError::NotFound);
    }
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| AppError::Write(error.to_string()))?
        .join("overlay-preview");
    let source = path.clone();
    let preview =
        tauri::async_runtime::spawn_blocking(move || video::preview_source(&source, &cache_dir))
            .await
            .map_err(|error| {
                AppError::VideoExport(format!("Video preview worker stopped: {error}"))
            })??;
    app.asset_protocol_scope()
        .allow_file(&preview)
        .map_err(|error| AppError::Read(format!("{}: {error}", preview.display())))?;
    Ok(preview.to_string_lossy().into_owned())
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let app_data = app.path().app_data_dir()?;
            let logs_dir = app_data.join("logs");
            std::fs::create_dir_all(&logs_dir)?;
            let diagnostics_path = logs_dir.join("discovery.log");
            let appender = tracing_appender::rolling::never(&logs_dir, "discovery.log");
            let (log_writer, log_guard) = tracing_appender::non_blocking(appender);
            let filter = tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("astronav_mission_control_lib=debug,astronav_mission_control=debug"));
            let _ = tracing_subscriber::registry()
                .with(filter)
                .with(
                    tracing_subscriber::fmt::layer()
                        .with_ansi(false)
                        .with_writer(log_writer),
                )
                .with(
                    tracing_subscriber::fmt::layer()
                        .with_ansi(true)
                        .with_writer(std::io::stdout),
                )
                .try_init();
            tracing::info!(version = env!("CARGO_PKG_VERSION"), diagnostics = %diagnostics_path.display(), "AstroNav Mission Control started");
            let mock = std::env::args()
                .position(|a| a == "--mock-nano")
                .and_then(|i| std::env::args().nth(i + 1))
                .map(PathBuf::from)
                .or_else(|| std::env::var_os("ASTRONAV_MOCK_NANO_PATH").map(PathBuf::from));
            let library = FlightLibrary::new(app_data.clone()).map_err(|e| e.to_string())?;
            // The app works without them, so a failure must not stop the start.
            if let Err(error) = library.add_examples() {
                tracing::warn!(%error, "could not add the example flights");
            }
            let state = AppState {
                mock,
                selected: Mutex::new(None),
                library,
                recovery: app_data.join("recovery"),
                busy: BusyTracker::new(),
                pending_update: Mutex::new(None),
                _log_guard: log_guard,
            };
            app.manage(state);
            app.manage(discord::DiscordPresence::default());
            devices::watch::spawn(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_devices,
            frontend_log,
            select_device,
            get_device,
            check_device_firmware,
            update_device_firmware,
            recover_device_firmware,
            eject_device,
            read_settings,
            write_settings,
            list_device_flights,
            import_device_flight,
            open_device_flight,
            export_device_flight,
            delete_device_flight,
            list_library_flights,
            open_library_flight,
            delete_library_flight,
            set_example_flights,
            export_library_flight,
            begin_overlay_export,
            write_overlay_frame,
            abort_overlay_export,
            finish_overlay_export,
            cancel_overlay_export,
            overlay_export_active,
            allow_video_file,
            updates::check_for_update,
            updates::install_update,
            discord::discord_set_presence,
            discord::discord_clear_presence
        ])
        .build(tauri::generate_context!())
        .expect("Tauri runtime failed")
        .run(|app, event| {
            // Never leave an orphaned FFmpeg encoding in the background after the app quits.
            if let tauri::RunEvent::Exit = event {
                video::shutdown_export();
                app.state::<discord::DiscordPresence>().shutdown();
            }
        })
}

#[cfg(test)]
mod end_to_end_tests {
    use super::*;
    use std::fs;

    fn copy_tree(source: &Path, destination: &Path) {
        fs::create_dir_all(destination).unwrap();
        for entry in fs::read_dir(source).unwrap().flatten() {
            let target = destination.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_tree(&entry.path(), &target);
            } else {
                fs::copy(entry.path(), target).unwrap();
            }
        }
    }

    #[test]
    fn a_mounted_nano_is_not_in_the_bootloader() {
        let workspace = tempfile::tempdir().unwrap();
        let nano = workspace.path().join("nano");
        copy_tree(Path::new("tests/fixtures/mock-nano"), &nano);
        let device = AstroNavNanoFlightComputer::open(nano.clone()).unwrap();
        assert!(find_device(Some(&nano), device.connection_id()).is_some());
        assert!(find_device(Some(&nano), "another-nano").is_none());
        fs::remove_file(nano.join("Settings.ini")).unwrap();
        assert!(find_device(Some(&nano), device.connection_id()).is_none());
    }

    #[test]
    fn library_link_requires_matching_content() {
        let workspace = tempfile::tempdir().unwrap();
        let nano = workspace.path().join("nano");
        copy_tree(Path::new("tests/fixtures/mock-nano"), &nano);
        let device = AstroNavNanoFlightComputer::open(nano.clone()).unwrap();
        let library = FlightLibrary::new(workspace.path().join("app-data")).unwrap();
        let flight = device.list_flights().unwrap().remove(0);
        let source = device.source_path(&flight).unwrap();
        let imported = library
            .import(
                &source,
                flight.device_serial.clone(),
                flight.source_filename.clone(),
            )
            .unwrap();
        let mut rows = device.list_flights().unwrap();
        link_imports(&mut rows, &library.list().unwrap());
        assert_eq!(rows[0].library_flight_id, Some(imported.flight_id));
        // Same serial and filename, but the log on the device was replaced.
        let mut changed = fs::read(&source).unwrap();
        changed.extend_from_slice(b"\n");
        fs::write(&source, changed).unwrap();
        let mut rows = device.list_flights().unwrap();
        link_imports(&mut rows, &library.list().unwrap());
        assert_eq!(rows[0].library_flight_id, None);
    }

    #[test]
    fn mock_nano_settings_import_and_offline_replay() {
        let workspace = tempfile::tempdir().unwrap();
        let nano = workspace.path().join("nano");
        copy_tree(Path::new("tests/fixtures/mock-nano"), &nano);
        let device = AstroNavNanoFlightComputer::open(nano.clone()).unwrap();
        assert_eq!(
            device
                .device_info()
                .unwrap()
                .profile
                .serial_number
                .as_deref(),
            Some("AN-90GJX95L")
        );

        let loaded = device.read_settings().unwrap();
        let mut update = loaded.settings.clone();
        update.launch_threshold_g = Some(2.5);
        let saved = device
            .write_settings(&loaded.revision, update, &workspace.path().join("recovery"))
            .unwrap();
        assert_eq!(saved.settings.launch_threshold_g, Some(2.5));
        assert!(
            fs::read_to_string(nano.join("Settings.ini"))
                .unwrap()
                .contains("PRESERVE_ME = yes")
        );
        assert!(matches!(
            device.write_settings("stale", saved.settings, &workspace.path().join("recovery")),
            Err(AppError::SettingsConflict)
        ));

        let readable = device
            .list_flights()
            .unwrap()
            .into_iter()
            .find(|f| f.analysis.is_some())
            .unwrap();
        let library = FlightLibrary::new(workspace.path().join("app-data")).unwrap();
        let first = library
            .import(
                &device.source_path(&readable).unwrap(),
                readable.device_serial.clone(),
                readable.source_filename.clone(),
            )
            .unwrap();
        let duplicate = library
            .import(
                &device.source_path(&readable).unwrap(),
                readable.device_serial,
                readable.source_filename,
            )
            .unwrap();
        assert_eq!(first.flight_id, duplicate.flight_id);
        assert!(!library.load(&first.flight_id).unwrap().samples.is_empty());
        fs::write(
            workspace
                .path()
                .join("app-data/flights")
                .join(&first.flight_id)
                .join("metadata.json"),
            b"damaged",
        )
        .unwrap();
        let recovered = library.list().unwrap();
        assert!(
            recovered[0]
                .warnings
                .iter()
                .any(|w| w.code == "METADATA_RECOVERED")
        );
        fs::remove_dir_all(nano).unwrap();
        assert!(!library.load(&first.flight_id).unwrap().samples.is_empty());
    }
}
