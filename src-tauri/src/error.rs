use serde::Serialize;
use std::{io, path::Path};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("No flight computer was found")]
    DeviceNotFound,
    #[error("More than one flight computer is connected")]
    MultipleDevices,
    #[error("The device signature is invalid")]
    InvalidSignature,
    #[error("The device was disconnected")]
    Disconnected,
    #[error("Could not read device data: {0}")]
    Read(String),
    #[error("Could not write device data: {0}")]
    Write(String),
    #[error("The saved settings could not be verified")]
    SaveVerification,
    #[error("Settings changed on the device")]
    SettingsConflict,
    #[error("Invalid setting {field}: {message}")]
    InvalidSetting { field: String, message: String },
    #[error("Invalid Settings.ini: {0}")]
    InvalidIni(String),
    #[error("The configured log directory is missing")]
    MissingLogDirectory,
    #[error("Invalid flight CSV: {0}")]
    InvalidCsv(String),
    #[error("Unsupported flight log format: {0}")]
    UnsupportedLogFormat(String),
    #[error("Local storage failed: {0}")]
    Storage(String),
    #[error("A configured device path is unsafe: {0}")]
    UnsafePath(String),
    #[error("The requested item was not found")]
    NotFound,
    #[error("FFmpeg is required for MP4 overlay export but was not found on PATH")]
    VideoEncoderMissing,
    #[error("Video export failed: {0}")]
    VideoExport(String),
    #[error("Another video export is already running")]
    ExportInProgress,
    #[error("The video export was cancelled")]
    ExportCancelled,
    #[error(
        "Finish the running video export, device operation or firmware update before installing the update"
    )]
    UpdateBlocked,
    #[error("An update is being installed; try again after the app restarts")]
    UpdateInProgress,
    #[error("Could not check for updates. Check your internet connection and try again.")]
    UpdateCheck(String),
    #[error("The update could not be downloaded or verified")]
    Update(String),
    /// A transient failure (network, bootloader timing) that is worth retrying.
    #[error("The device firmware could not be updated: {0}")]
    DeviceUpdate(String),
    /// The update stopped after the Nano entered its bootloader, so it can only be finished there.
    #[error("The device firmware could not be updated: {0}")]
    DeviceInBootloader(String),
    /// The release or device was rejected; retrying gives the same result.
    #[error("The device firmware could not be updated: {0}")]
    DeviceUpdateRejected(String),
    #[error(
        "Finish the running video export or device operation before updating the device firmware"
    )]
    FirmwareUpdateBlocked,
    #[error("A device firmware update is in progress; try again when it finishes")]
    FirmwareUpdateInProgress,
    #[error(
        "Finish the running device operation, video export or update before ejecting the device"
    )]
    EjectBlocked,
    #[error("The device is being ejected; try again after reconnecting it")]
    EjectInProgress,
    #[error(
        "{0} is still in use by another program. Close any files or file explorer windows open on the device and try again."
    )]
    DriveInUse(String),
    #[error("The device could not be ejected: {0}")]
    Eject(String),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorPayload {
    pub code: &'static str,
    pub message: String,
    pub retryable: bool,
    pub details: Option<String>,
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::DeviceNotFound => "DEVICE_NOT_FOUND",
            Self::MultipleDevices => "MULTIPLE_DEVICES_FOUND",
            Self::InvalidSignature => "INVALID_DEVICE_SIGNATURE",
            Self::Disconnected => "DEVICE_DISCONNECTED",
            Self::Read(_) => "READ_FAILURE",
            Self::Write(_) => "WRITE_FAILURE",
            Self::SaveVerification => "SAVE_VERIFICATION_FAILURE",
            Self::SettingsConflict => "SETTINGS_CONFLICT",
            Self::InvalidSetting { .. } => "INVALID_SETTING",
            Self::InvalidIni(_) => "INVALID_INI",
            Self::MissingLogDirectory => "MISSING_LOG_DIRECTORY",
            Self::InvalidCsv(_) => "INVALID_CSV",
            Self::UnsupportedLogFormat(_) => "UNSUPPORTED_LOG_FORMAT",
            Self::Storage(_) => "LOCAL_STORAGE_FAILURE",
            Self::UnsafePath(_) => "UNSAFE_PATH",
            Self::NotFound => "NOT_FOUND",
            Self::VideoEncoderMissing => "VIDEO_ENCODER_MISSING",
            Self::VideoExport(_) => "VIDEO_EXPORT_FAILURE",
            Self::ExportInProgress => "EXPORT_IN_PROGRESS",
            Self::ExportCancelled => "EXPORT_CANCELLED",
            Self::UpdateBlocked => "UPDATE_BLOCKED",
            Self::UpdateInProgress => "UPDATE_IN_PROGRESS",
            Self::UpdateCheck(_) => "UPDATE_CHECK_FAILURE",
            Self::Update(_) => "UPDATE_FAILURE",
            Self::DeviceUpdate(_) => "DEVICE_UPDATE_FAILURE",
            Self::DeviceInBootloader(_) => "DEVICE_IN_BOOTLOADER",
            Self::DeviceUpdateRejected(_) => "DEVICE_UPDATE_REJECTED",
            Self::FirmwareUpdateBlocked => "FIRMWARE_UPDATE_BLOCKED",
            Self::FirmwareUpdateInProgress => "FIRMWARE_UPDATE_IN_PROGRESS",
            Self::EjectBlocked => "EJECT_BLOCKED",
            Self::EjectInProgress => "EJECT_IN_PROGRESS",
            Self::DriveInUse(_) => "DRIVE_IN_USE",
            Self::Eject(_) => "EJECT_FAILURE",
        }
    }
    pub fn retryable(&self) -> bool {
        matches!(
            self,
            Self::Disconnected
                | Self::Read(_)
                | Self::Write(_)
                | Self::DeviceUpdate(_)
                | Self::DeviceInBootloader(_)
                | Self::DriveInUse(_)
        )
    }
    pub fn payload(self) -> ErrorPayload {
        ErrorPayload {
            code: self.code(),
            retryable: self.retryable(),
            message: self.to_string(),
            details: None,
        }
    }
    pub fn read(path: &Path, error: io::Error) -> Self {
        if error.kind() == io::ErrorKind::NotFound {
            Self::Disconnected
        } else {
            Self::Read(format!("{}: {error}", path.display()))
        }
    }
}
impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        ErrorPayload {
            code: self.code(),
            message: self.to_string(),
            retryable: self.retryable(),
            details: None,
        }
        .serialize(s)
    }
}
pub type Result<T> = std::result::Result<T, AppError>;
