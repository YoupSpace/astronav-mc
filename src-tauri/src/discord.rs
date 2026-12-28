use discord_rich_presence::{
    DiscordIpc, DiscordIpcClient,
    activity::{Activity, Assets, Button, Timestamps},
};
use serde::Deserialize;
use std::sync::{
    Mutex, TryLockError,
    atomic::{AtomicBool, Ordering},
};

/// Discord application that owns the Rich Presence text.
const CLIENT_ID: &str = "1558924652041080952";
/// Discord loads this file from `main`, so moving `assets/discord-logo.png` breaks installed apps.
const LARGE_IMAGE: &str =
    "https://raw.githubusercontent.com/YoupSpace/astronav-mc/main/assets/discord-logo.png";
/// Shown to other Discord users as a button and as the image link. Discord does not
/// show activity buttons on your own profile.
const SITE_URL: &str = "https://github.com/YoupSpace/astronav-mc";
const SITE_LABEL: &str = "Get AstroNav Mission Control";

/// Discord rejects presence fields shorter than 2 or longer than 128 characters.
const FIELD_MAX: usize = 128;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub details: String,
    pub state: Option<String>,
    /// Unix time in milliseconds.
    pub started_at: Option<i64>,
}

/// Presence is a best-effort courtesy: Discord may be closed, restarted, or absent,
/// so every failure drops the connection and the next update tries again.
#[derive(Default)]
pub struct DiscordPresence {
    state: Mutex<State>,
    /// Set on exit, outside the lock, so a request that was waiting for it is refused.
    closed: AtomicBool,
}

/// Requests run on separate tasks and can arrive out of order. Anything older than the last
/// applied number is dropped, so a late set cannot undo a clear.
#[derive(Default)]
struct State {
    client: Option<DiscordIpcClient>,
    last_seq: u64,
}

impl State {
    /// Claims `seq` unless a newer request was already applied.
    fn claim(&mut self, seq: u64) -> bool {
        if seq <= self.last_seq {
            return false;
        }
        self.last_seq = seq;
        true
    }
}

fn field(value: &str) -> Option<String> {
    let value: String = value.trim().chars().take(FIELD_MAX).collect();
    (value.chars().count() >= 2).then_some(value)
}

impl DiscordPresence {
    fn set(&self, seq: u64, presence: &Presence) -> Result<(), String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "presence lock failed".to_string())?;
        if self.closed.load(Ordering::SeqCst) || !state.claim(seq) {
            return Ok(());
        }
        let activity = activity(presence);
        // A stale connection (Discord restarted) only shows up when writing to it,
        // so reconnect once and resend instead of dropping this update.
        for attempt in 0..2 {
            if state.client.is_none() {
                let mut client = DiscordIpcClient::new(CLIENT_ID);
                client.connect().map_err(|e| e.to_string())?;
                tracing::info!("connected to Discord IPC");
                state.client = Some(client);
            }
            let client = state.client.as_mut().expect("client connected above");
            match client.set_activity(activity.clone()) {
                Ok(()) => return Ok(()),
                Err(error) => {
                    let _ = client.close();
                    state.client = None;
                    if attempt == 1 {
                        return Err(error.to_string());
                    }
                }
            }
        }
        unreachable!("the loop returns on its last attempt")
    }

    fn clear(&self, seq: u64) {
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        if !self.closed.load(Ordering::SeqCst) && state.claim(seq) {
            disconnect(&mut state);
        }
    }

    /// Never waits: a request blocked on an unresponsive Discord holds the lock, and closing
    /// the pipe at exit clears the presence anyway.
    pub fn shutdown(&self) {
        self.closed.store(true, Ordering::SeqCst);
        let mut state = match self.state.try_lock() {
            Ok(state) => state,
            Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => {
                tracing::debug!("Discord IPC busy at exit; leaving presence to the closing pipe");
                return;
            }
        };
        state.last_seq = u64::MAX;
        disconnect(&mut state);
    }
}

fn disconnect(state: &mut State) {
    if let Some(mut client) = state.client.take() {
        let _ = client.clear_activity();
        let _ = client.close();
        tracing::info!("disconnected from Discord IPC");
    }
}

fn activity(presence: &Presence) -> Activity<'static> {
    let mut activity = Activity::new()
        .assets(
            Assets::new()
                .large_image(LARGE_IMAGE)
                .large_text("AstroNav Mission Control")
                .large_url(SITE_URL),
        )
        .buttons(vec![Button::new(SITE_LABEL, SITE_URL)]);
    if let Some(details) = field(&presence.details) {
        activity = activity.details(details);
    }
    if let Some(state) = presence.state.as_deref().and_then(field) {
        activity = activity.state(state);
    }
    if let Some(start) = presence.started_at {
        activity = activity.timestamps(Timestamps::new().start(start));
    }
    activity
}

#[tauri::command]
pub async fn discord_set_presence(app: tauri::AppHandle, seq: u64, presence: Presence) {
    use tauri::Manager;
    // IPC writes block; keep them off the async runtime's worker threads.
    let _ = tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = app.state::<DiscordPresence>().set(seq, &presence) {
            tracing::debug!(%error, "Discord presence update skipped");
        }
    })
    .await;
}

#[tauri::command]
pub async fn discord_clear_presence(app: tauri::AppHandle, seq: u64) {
    use tauri::Manager;
    let _ = tauri::async_runtime::spawn_blocking(move || app.state::<DiscordPresence>().clear(seq))
        .await;
}

#[cfg(test)]
mod tests {
    use super::{DiscordPresence, FIELD_MAX, Presence, State, field};

    #[test]
    fn older_requests_are_dropped() {
        let mut state = State::default();
        assert!(state.claim(2));
        assert!(
            !state.claim(1),
            "a set sent before a clear must not apply after it"
        );
        assert!(!state.claim(2));
        assert!(state.claim(3));
    }
    #[test]
    fn shutdown_never_waits_for_a_busy_connection() {
        let presence = DiscordPresence::default();
        let busy = presence.state.lock().unwrap();
        presence.shutdown();
        drop(busy);
        // The request that was waiting for the lock is refused without connecting.
        let update = Presence {
            details: "Flight replay".into(),
            state: None,
            started_at: None,
        };
        assert_eq!(presence.set(1, &update), Ok(()));
        assert!(presence.state.lock().unwrap().client.is_none());
    }
    #[test]
    fn field_trims_and_enforces_discord_length_limits() {
        assert_eq!(
            field("  Replaying a flight "),
            Some("Replaying a flight".into())
        );
        assert_eq!(field("x"), None);
        assert_eq!(field("  "), None);
        assert_eq!(field(&"a".repeat(200)).map(|v| v.len()), Some(FIELD_MAX));
    }
}
