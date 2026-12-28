// Prevents an additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // WebView2 stops all animation when Windows "Animation effects" is off, and some drivers are
    // on Chromium's GPU blocklist. SAFETY: no other threads run yet.
    unsafe {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--force-prefers-no-reduced-motion --ignore-gpu-blocklist",
        );
    }
    astronav_mission_control_lib::run();
}
