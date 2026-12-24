//! Brightness OSD: when the built-in screen's brightness changes (keys, quick
//! settings), the island shows a level bar for a moment.
//!
//! Windows calls back when the level moves, so nothing is polled. It's the
//! level the user set: dimming while idle and the light sensor don't count.
//!
//! ponytail: laptops only (a battery means a built-in screen). All-in-ones and
//! external monitors over DDC/CI would each need their own source.

use std::ffi::c_void;
use std::sync::mpsc::{self, Sender};
use std::time::Duration;

use windows::Win32::Foundation::{ERROR_SUCCESS, HANDLE};
use windows::Win32::System::Power::{
    DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, POWERBROADCAST_SETTING, PowerSettingRegisterNotification,
};
use windows::Win32::System::SystemServices::GUID_DEVICE_POWER_POLICY_VIDEO_BRIGHTNESS;
use windows::Win32::UI::WindowsAndMessaging::DEVICE_NOTIFY_CALLBACK;

use super::{Activities, Activity, Style, battery};
use crate::i18n;

const SHOW_FOR: Duration = Duration::from_millis(1600);

/// `context` is the watcher's `Sender`, `setting` a `POWERBROADCAST_SETTING` holding the percentage.
unsafe extern "system" fn changed(
    context: *const c_void,
    _kind: u32,
    setting: *const c_void,
) -> u32 {
    let setting = setting.cast::<POWERBROADCAST_SETTING>();
    unsafe {
        if !setting.is_null() && (*setting).DataLength as usize == size_of::<u32>() {
            let percent = (&raw const (*setting).Data).cast::<u32>().read_unaligned();
            let _ = (*context.cast::<Sender<u32>>()).send(percent);
        }
    }
    ERROR_SUCCESS.0
}

pub fn watch(activities: Activities) {
    if !battery::present() {
        return;
    }
    // Windows keeps pointers to both: they live on this thread, whose loop below never ends.
    let (tx, rx) = mpsc::channel::<u32>();
    let subscription = DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS {
        Callback: Some(changed),
        Context: (&raw const tx).cast_mut().cast(),
    };
    let mut registration = std::ptr::null_mut();
    let status = unsafe {
        PowerSettingRegisterNotification(
            &GUID_DEVICE_POWER_POLICY_VIDEO_BRIGHTNESS,
            DEVICE_NOTIFY_CALLBACK,
            HANDLE((&raw const subscription).cast_mut().cast()),
            &mut registration,
        )
    };
    if status != ERROR_SUCCESS {
        log::warn!("brightness: {status:?}");
        return;
    }

    // Windows reports the current level right away: that one isn't a change.
    let mut last = rx.recv().ok();
    while let Ok(percent) = rx.recv() {
        if last.replace(percent) != Some(percent) {
            show(&activities, percent);
        }
    }
}

fn show(activities: &Activities, percent: u32) {
    let mut alert = Activity::alert("system.brightness", "brightness", SHOW_FOR);
    alert.title = i18n::t(activities.app(), "system.brightness.title");
    alert.icon = Some("brightness".into());
    alert.progress = Some(f64::from(percent.min(100)) / 100.0);
    alert.priority = 100;
    alert.style = Style::Level;
    activities.upsert(alert);
}
