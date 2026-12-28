use crate::{
    AppState,
    error::{AppError, Result},
};
use serde::Serialize;
use std::{future::Future, time::Duration};
use tauri::{AppHandle, State, ipc::Channel};
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// The plugin sets no HTTP timeout; a stalled request would otherwise hang the check
/// or hold the install guard forever.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(15 * 60);

fn update_error(error: impl std::fmt::Display) -> AppError {
    AppError::Update(error.to_string())
}

fn check_error(error: impl std::fmt::Display) -> AppError {
    AppError::UpdateCheck(error.to_string())
}

async fn with_timeout<T>(
    duration: Duration,
    request: impl Future<Output = Result<T>>,
    on_timeout: AppError,
) -> Result<T> {
    tokio::time::timeout(duration, request)
        .await
        .unwrap_or(Err(on_timeout))
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<UpdateInfo>> {
    let updater = app.updater().map_err(check_error)?;
    let update = with_timeout(
        CHECK_TIMEOUT,
        async { updater.check().await.map_err(check_error) },
        check_error("timed out"),
    )
    .await
    .inspect_err(|error| tracing::warn!(?error, "update check failed"))?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone(),
    });
    tracing::info!(available = ?info.as_ref().map(|i| &i.version), "update check completed");
    *state
        .pending_update
        .lock()
        .map_err(|_| AppError::UpdateCheck("update state lock failed".into()))? = update;
    Ok(info)
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    progress: Channel<UpdateProgress>,
) -> Result<()> {
    let _install = state.busy.begin_install()?;
    let update = state
        .pending_update
        .lock()
        .map_err(|_| AppError::Update("update state lock failed".into()))?
        .clone()
        .ok_or(AppError::NotFound)?;
    tracing::info!(version = %update.version, "installing update");
    let mut downloaded: u64 = 0;
    let install = async {
        update
            .download_and_install(
                |chunk, total| {
                    downloaded += chunk as u64;
                    let _ = progress.send(UpdateProgress { downloaded, total });
                },
                || tracing::info!("update download finished"),
            )
            .await
            .map_err(update_error)
    };
    with_timeout(INSTALL_TIMEOUT, install, update_error("timed out"))
        .await
        .inspect_err(|error| tracing::error!(?error, "update install failed"))?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn update_info_serializes_camel_case() {
        let info = UpdateInfo {
            version: "0.2.0".into(),
            notes: Some("Fixes".into()),
        };
        assert_eq!(
            serde_json::to_string(&info).unwrap(),
            r#"{"version":"0.2.0","notes":"Fixes"}"#
        );
    }

    #[test]
    fn stalled_request_times_out_into_given_error() {
        let result: Result<()> = tauri::async_runtime::block_on(with_timeout(
            std::time::Duration::from_millis(20),
            std::future::pending(),
            AppError::UpdateCheck("timed out".into()),
        ));
        assert!(matches!(result, Err(AppError::UpdateCheck(_))));
    }

    #[test]
    fn completed_request_passes_through() {
        let result = tauri::async_runtime::block_on(with_timeout(
            std::time::Duration::from_secs(5),
            async { Ok(7) },
            AppError::UpdateCheck("timed out".into()),
        ));
        assert_eq!(result.unwrap(), 7);
    }

    #[test]
    fn install_failure_message_hides_raw_detail() {
        let error = AppError::Update("error sending request: bad signature".into());
        assert_eq!(error.code(), "UPDATE_FAILURE");
        assert_eq!(
            error.to_string(),
            "The update could not be downloaded or verified"
        );
    }

    #[test]
    fn check_failure_has_its_own_code_and_message() {
        let error = AppError::UpdateCheck("error sending request".into());
        assert_eq!(error.code(), "UPDATE_CHECK_FAILURE");
        assert!(error.to_string().starts_with("Could not check for updates"));
    }

    #[test]
    fn progress_serializes_camel_case() {
        let progress = UpdateProgress {
            downloaded: 10,
            total: Some(100),
        };
        assert_eq!(
            serde_json::to_string(&progress).unwrap(),
            r#"{"downloaded":10,"total":100}"#
        );
    }
}
