//! Volume OSD: when the default output's volume or mute changes, the island
//! shows a level bar for a moment. Follows the user when they switch devices
//! (a device switch itself is not announced).
//!
//! Waits on the endpoint's change notifications rather than polling the level:
//! the thread wakes when the volume moves, plus every 2 s to follow the
//! default device.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::Duration;

use windows::Win32::Media::Audio::Endpoints::{
    IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl,
};
use windows::Win32::Media::Audio::{
    AUDIO_VOLUME_NOTIFICATION_DATA, IMMDeviceEnumerator, MMDeviceEnumerator, eMultimedia, eRender,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
};
use windows::core::{Result, implement};

use super::{Activities, Activity, Style};
use crate::i18n;

/// How often the default device is re-resolved.
const DEVICE_EVERY: Duration = Duration::from_secs(2);
const SHOW_FOR: Duration = Duration::from_millis(1600);

/// Wakes the watcher when the endpoint's volume or mute changes.
#[implement(IAudioEndpointVolumeCallback)]
struct Changed(Sender<()>);

impl IAudioEndpointVolumeCallback_Impl for Changed_Impl {
    fn OnNotify(&self, _: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }
}

struct Endpoint {
    id: String,
    volume: IAudioEndpointVolume,
    callback: IAudioEndpointVolumeCallback,
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        let _ = unsafe { self.volume.UnregisterControlChangeNotify(&self.callback) };
    }
}

pub fn watch(activities: Activities) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let Ok(enumerator) = (unsafe {
        CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
    }) else {
        log::warn!("volume: no audio device enumerator");
        return;
    };

    let (tx, rx) = mpsc::channel();
    let mut endpoint: Option<Endpoint> = None;
    let mut last: Option<(f32, bool)> = None;
    loop {
        match rx.recv_timeout(DEVICE_EVERY) {
            Ok(()) => {}
            Err(RecvTimeoutError::Timeout) => {
                match default_id(&enumerator) {
                    Ok(id) if endpoint.as_ref().is_some_and(|e| e.id == id) => {}
                    Ok(_) => {
                        // New device: take its level silently.
                        endpoint = default_endpoint(&enumerator, &tx).ok();
                        last = endpoint.as_ref().and_then(|e| read(&e.volume).ok());
                    }
                    Err(_) => {
                        // No output device (e.g. headphones unplugged on a desktop).
                        endpoint = None;
                        last = None;
                    }
                }
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }

        if let Some(ep) = &endpoint
            && let Ok(current) = read(&ep.volume)
        {
            if let Some(previous) = last
                && ((previous.0 - current.0).abs() > 0.004 || previous.1 != current.1)
            {
                show(&activities, current.0, current.1);
            }
            last = Some(current);
        }
    }
}

fn default_id(enumerator: &IMMDeviceEnumerator) -> Result<String> {
    unsafe {
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
        let raw = device.GetId()?;
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as _));
        Ok(id)
    }
}

fn default_endpoint(enumerator: &IMMDeviceEnumerator, tx: &Sender<()>) -> Result<Endpoint> {
    unsafe {
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
        let raw = device.GetId()?;
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as _));
        let volume = device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)?;
        let callback: IAudioEndpointVolumeCallback = Changed(tx.clone()).into();
        volume.RegisterControlChangeNotify(&callback)?;
        Ok(Endpoint {
            id,
            volume,
            callback,
        })
    }
}

fn read(volume: &IAudioEndpointVolume) -> Result<(f32, bool)> {
    unsafe {
        Ok((
            volume.GetMasterVolumeLevelScalar()?,
            volume.GetMute()?.as_bool(),
        ))
    }
}

fn show(activities: &Activities, level: f32, muted: bool) {
    let app = activities.app();
    let mut alert = Activity::alert("system.volume", "volume", SHOW_FOR);
    alert.title = i18n::t(
        app,
        if muted {
            "system.volume.muted"
        } else {
            "system.volume.title"
        },
    );
    alert.icon = Some(
        if muted || level <= 0.001 {
            "mute"
        } else {
            "volume"
        }
        .into(),
    );
    alert.progress = Some(if muted { 0.0 } else { level as f64 });
    alert.priority = 100;
    alert.style = Style::Level;
    activities.upsert(alert);
}
