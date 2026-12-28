//! Safely ejects a Nano's drive. The Nano only reloads Settings.ini after the SCSI eject command.
//! A drive that another program still uses is never forced off.
use crate::error::{AppError, Result};
use std::path::Path;

#[cfg(windows)]
pub fn eject(root: &Path) -> Result<()> {
    use std::{ffi::c_void, ptr, thread, time::Duration};
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE},
        Storage::FileSystem::{
            CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, FlushFileBuffers, OPEN_EXISTING,
        },
        System::{
            IO::DeviceIoControl,
            Ioctl::{
                FSCTL_DISMOUNT_VOLUME, FSCTL_LOCK_VOLUME, IOCTL_STORAGE_EJECT_MEDIA,
                IOCTL_STORAGE_MEDIA_REMOVAL, PREVENT_MEDIA_REMOVAL,
            },
        },
    };

    struct Volume(HANDLE);
    impl Drop for Volume {
        fn drop(&mut self) {
            // SAFETY: the handle came from a successful CreateFileW and is closed once.
            unsafe { CloseHandle(self.0) };
        }
    }
    fn control(
        volume: &Volume,
        code: u32,
        input: Option<&PREVENT_MEDIA_REMOVAL>,
    ) -> std::io::Result<()> {
        let (buffer, size) = match input {
            Some(value) => (
                value as *const PREVENT_MEDIA_REMOVAL as *const c_void,
                size_of::<PREVENT_MEDIA_REMOVAL>() as u32,
            ),
            None => (ptr::null(), 0),
        };
        let mut returned = 0u32;
        // SAFETY: the handle is open, the input buffer outlives the call and no output buffer is used.
        let ok = unsafe {
            DeviceIoControl(
                volume.0,
                code,
                buffer,
                size,
                ptr::null_mut(),
                0,
                &mut returned,
                ptr::null_mut(),
            )
        };
        if ok == 0 {
            Err(std::io::Error::last_os_error())
        } else {
            Ok(())
        }
    }

    let letter = drive_letter(root)
        .ok_or_else(|| AppError::Eject(format!("{} is not a drive", root.display())))?;
    let label = format!("{letter}:");
    let path: Vec<u16> = format!(r"\\.\{letter}:")
        .encode_utf16()
        .chain(Some(0))
        .collect();
    // SAFETY: path is a NUL-terminated UTF-16 string that outlives the call.
    let handle = unsafe {
        CreateFileW(
            path.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            ptr::null(),
            OPEN_EXISTING,
            0,
            ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(AppError::Eject(format!(
            "could not open {label}: {}",
            std::io::Error::last_os_error()
        )));
    }
    let volume = Volume(handle);
    // SAFETY: the handle is open.
    if unsafe { FlushFileBuffers(volume.0) } == 0 {
        return Err(AppError::Eject(format!(
            "could not finish writing to {label}: {}",
            std::io::Error::last_os_error()
        )));
    }
    // Explorer and antivirus scanners often hold the drive for a moment after a write.
    // Other errors do not go away by waiting, so they are reported at once.
    const ERROR_ACCESS_DENIED: i32 = 5;
    const ERROR_SHARING_VIOLATION: i32 = 32;
    const ERROR_LOCK_VIOLATION: i32 = 33;
    let mut attempt = 0;
    while let Err(error) = control(&volume, FSCTL_LOCK_VOLUME, None) {
        if !matches!(
            error.raw_os_error(),
            Some(ERROR_ACCESS_DENIED | ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION)
        ) {
            return Err(AppError::Eject(format!("could not lock {label}: {error}")));
        }
        attempt += 1;
        if attempt == 10 {
            tracing::warn!(drive = %label, %error, "drive stayed in use; eject cancelled");
            return Err(AppError::DriveInUse(label));
        }
        thread::sleep(Duration::from_millis(500));
    }
    control(&volume, FSCTL_DISMOUNT_VOLUME, None)
        .map_err(|error| AppError::Eject(format!("could not release {label}: {error}")))?;
    control(
        &volume,
        IOCTL_STORAGE_MEDIA_REMOVAL,
        Some(&PREVENT_MEDIA_REMOVAL {
            PreventMediaRemoval: false,
        }),
    )
    .map_err(|error| AppError::Eject(format!("could not allow removal of {label}: {error}")))?;
    match control(&volume, IOCTL_STORAGE_EJECT_MEDIA, None) {
        Ok(()) => {}
        // Everything is written and released by now. The Nano leaves USB mode as soon as
        // it gets the command, often before Windows has its answer.
        Err(error) if device_gone(&error) => {
            tracing::info!(drive = %label, %error, "Nano left while answering the eject command")
        }
        Err(error) => {
            return Err(AppError::Eject(format!(
                "{label} was released but did not accept the eject command: {error}"
            )));
        }
    }
    tracing::info!(drive = %label, "ejected Nano drive");
    Ok(())
}

/// Whether Windows reports that the device itself is no longer there.
#[cfg_attr(not(windows), allow(dead_code))]
fn device_gone(error: &std::io::Error) -> bool {
    const ERROR_NO_SUCH_DEVICE: i32 = 433;
    const ERROR_DEVICE_NOT_CONNECTED: i32 = 1167;
    const ERROR_DEVICE_REMOVED: i32 = 1617;
    matches!(
        error.raw_os_error(),
        Some(ERROR_NO_SUCH_DEVICE | ERROR_DEVICE_NOT_CONNECTED | ERROR_DEVICE_REMOVED)
    )
}

/// The letter of a drive root such as `D:\`; anything else (a folder, a UNC path) is refused.
#[cfg_attr(not(windows), allow(dead_code))]
fn drive_letter(root: &Path) -> Option<char> {
    match root.to_str()?.as_bytes() {
        [letter, b':', b'\\'] | [letter, b':'] if letter.is_ascii_alphabetic() => {
            Some(letter.to_ascii_uppercase() as char)
        }
        _ => None,
    }
}

/// Uses udisks, like desktop file managers, so polkit allows it for the logged-in user.
/// A refused eject mounts the drive again, so the user can retry.
#[cfg(target_os = "linux")]
pub fn eject(root: &Path) -> Result<()> {
    use std::process::Command;
    fn run(program: &str, args: &[&str]) -> std::result::Result<String, String> {
        let output = Command::new(program)
            .args(args)
            .output()
            .map_err(|error| format!("{program} could not be started: {error}"))?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
        }
    }

    let source = super::mounts::mount_source(root)
        .filter(|source| source.starts_with("/dev/"))
        .ok_or_else(|| AppError::Eject(format!("{} is not a mounted drive", root.display())))?;
    let info = run("udisksctl", &["info", "-b", &source]).map_err(AppError::Eject)?;
    let drive = udisks_drive(&info).ok_or_else(|| {
        AppError::Eject(format!("udisks does not know the drive behind {source}"))
    })?;
    // Checked before unmounting, so a missing tool never leaves the drive unmounted.
    Command::new("gdbus").arg("help").output().map_err(|_| AppError::Eject("gdbus is not installed; install it (usually in the glib2 or libglib2.0-bin package) or eject from the file manager".into()))?;
    if let Err(error) = run("udisksctl", &["unmount", "-b", &source]) {
        tracing::warn!(%source, %error, "unmount failed; eject cancelled");
        return Err(if error.contains("busy") {
            AppError::DriveInUse(root.display().to_string())
        } else {
            AppError::Eject(error)
        });
    }
    if let Err(error) = run(
        "gdbus",
        &[
            "call",
            "--system",
            "--dest",
            "org.freedesktop.UDisks2",
            "--object-path",
            &drive,
            "--method",
            "org.freedesktop.UDisks2.Drive.Eject",
            "{}",
        ],
    ) {
        tracing::warn!(%source, %drive, %error, "eject refused; mounting the drive again");
        return Err(match run("udisksctl", &["mount", "-b", &source]) {
            Ok(_) => AppError::Eject(format!(
                "the device did not accept the eject command ({error}). It was mounted again; try again or eject it from the file manager"
            )),
            Err(mount_error) => AppError::Eject(format!(
                "the device did not accept the eject command ({error}) and could not be mounted again ({mount_error}). Reconnect it before unplugging"
            )),
        });
    }
    tracing::info!(%source, %drive, "ejected Nano drive");
    Ok(())
}

/// Reads the drive object path from `udisksctl info` output, for example
/// `    Drive:  '/org/freedesktop/UDisks2/drives/Raspberry_Pi_Nano_1234'`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn udisks_drive(info: &str) -> Option<String> {
    info.lines()
        .find_map(|line| line.trim().strip_prefix("Drive:"))
        .map(|value| value.trim().trim_matches('\'').to_owned())
        .filter(|path| path.starts_with("/org/freedesktop/UDisks2/drives/"))
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn eject(_root: &Path) -> Result<()> {
    Err(AppError::Eject(
        "ejecting is not supported on this system; use the file manager instead".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_missing_device_counts_as_gone() {
        for code in [433, 1167, 1617] {
            assert!(device_gone(&std::io::Error::from_raw_os_error(code)));
        }
        // Access denied, not ready, I/O device error: the drive may still be there.
        for code in [5, 21, 1117] {
            assert!(!device_gone(&std::io::Error::from_raw_os_error(code)));
        }
    }

    #[test]
    fn only_drive_roots_have_a_letter() {
        assert_eq!(drive_letter(Path::new(r"d:\")), Some('D'));
        assert_eq!(drive_letter(Path::new("E:")), Some('E'));
        assert_eq!(drive_letter(Path::new(r"C:\Users\nano")), None);
        assert_eq!(drive_letter(Path::new(r"\\server\share")), None);
        assert_eq!(drive_letter(Path::new("tests/fixtures/mock-nano")), None);
    }

    #[test]
    fn finds_the_drive_object_of_a_partition() {
        let info = "/org/freedesktop/UDisks2/block_devices/sdb1:\n  org.freedesktop.UDisks2.Block:\n    Device:                     /dev/sdb1\n    Drive:                      '/org/freedesktop/UDisks2/drives/Raspberry_Pi_Pico_E6614103'\n";
        assert_eq!(
            udisks_drive(info).as_deref(),
            Some("/org/freedesktop/UDisks2/drives/Raspberry_Pi_Pico_E6614103")
        );
        assert_eq!(udisks_drive("    Drive:  '/'\n"), None);
        assert_eq!(udisks_drive("nothing here"), None);
    }
}
