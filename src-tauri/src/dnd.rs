//! Windows' Do Not Disturb (turned on by hand, by a focus session or by one of
//! its automatic rules). Asked only when something is about to call for
//! attention (~2 ms), so nothing has to watch it.

use tauri::{AppHandle, Manager};

/// Mirrors `behaviorSettings.followDnd` in `src/core/settings.ts`.
const FOLLOW_KEY: &str = "island.followDnd";

/// Do Not Disturb is on, and the user has the island follow it.
pub fn active(app: &AppHandle) -> bool {
    let follow = app
        .state::<crate::settings::Settings>()
        .get(FOLLOW_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    follow && is_on()
}

/// The frontend asks before the island opens on its own (`usePeek`).
#[tauri::command(async)]
pub fn do_not_disturb(app: AppHandle) -> bool {
    active(&app)
}

/// Windows versions that can't tell count as off: better a banner than a missed one.
#[cfg(windows)]
fn is_on() -> bool {
    use windows::UI::Notifications::{ToastNotificationManager, ToastNotificationMode};

    ToastNotificationManager::GetDefault()
        .and_then(|manager| manager.NotificationMode())
        .is_ok_and(|mode| mode != ToastNotificationMode::Unrestricted)
}

#[cfg(not(windows))]
fn is_on() -> bool {
    false
}
