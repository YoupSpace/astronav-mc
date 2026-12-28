//! Notifies the frontend when volumes are mounted or removed, so device views
//! refresh right away instead of waiting for the next poll.
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const DEVICES_CHANGED: &str = "devices-changed";

const POLL_INTERVAL: Duration = Duration::from_millis(750);
// A volume appears before its files are readable, so a second notification catches a
// Nano whose Settings.ini was not ready yet.
const SETTLE_DELAY: Duration = Duration::from_millis(1500);

#[cfg(windows)]
pub(crate) fn mounted_drives() -> u32 {
    // SAFETY: GetLogicalDrives has no preconditions and only returns a bitmask.
    unsafe { windows_sys::Win32::Storage::FileSystem::GetLogicalDrives() }
}

/// Mounted volumes as a comparable value: the drive bitmask on Windows, the mount points on
/// Linux. Neither read touches a disk.
#[cfg(windows)]
fn snapshot() -> u32 {
    mounted_drives()
}
#[cfg(target_os = "linux")]
fn snapshot() -> Vec<std::path::PathBuf> {
    super::mounts::removable_mounts()
}

#[cfg(windows)]
fn log_change(known: &u32, current: &u32) {
    tracing::info!(
        added = format!("{:#x}", current & !known),
        removed = format!("{:#x}", known & !current),
        "mounted volumes changed"
    );
}
#[cfg(target_os = "linux")]
fn log_change(known: &[std::path::PathBuf], current: &[std::path::PathBuf]) {
    let added: Vec<_> = current.iter().filter(|p| !known.contains(p)).collect();
    let removed: Vec<_> = known.iter().filter(|p| !current.contains(p)).collect();
    tracing::info!(?added, ?removed, "mounted volumes changed");
}

/// Starts a background thread that emits `devices-changed` whenever the set of
/// mounted volumes changes.
#[cfg(any(windows, target_os = "linux"))]
pub fn spawn(app: AppHandle) {
    std::thread::Builder::new()
        .name("volume-watcher".into())
        .spawn(move || {
            let mut known = snapshot();
            loop {
                std::thread::sleep(POLL_INTERVAL);
                let current = snapshot();
                if current == known {
                    continue;
                }
                log_change(&known, &current);
                let _ = app.emit(DEVICES_CHANGED, ());
                std::thread::sleep(SETTLE_DELAY);
                let _ = app.emit(DEVICES_CHANGED, ());
                known = snapshot();
            }
        })
        .map(|_| ())
        .unwrap_or_else(|error| tracing::error!(%error, "volume watcher could not start"));
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn spawn(_app: AppHandle) {}
