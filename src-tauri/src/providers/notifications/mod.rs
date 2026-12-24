//! Windows notifications (WhatsApp, Teams, Outlook, Discord…) mirrored into
//! the island: each new toast arrives as an alert, and the module keeps a
//! short history. Dismissing one in the Notification Center drops it here too.
//!
//! Windows only lets apps with *package identity* read notifications, so the
//! island registers a sparse package for itself (`package.rs`) on request.
//!
//! `NotificationChanged` can't be subscribed to from a desktop app, so this
//! polls, but cheaply: a read makes the notification service load every toast
//! in the Notification Center (~2.5 s of service work for 26 toasts, and a
//! write to its database), so it only reads when the database changed since
//! the last read (see [`store_stamp`]).

mod package;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use base64::Engine;
use serde::Serialize;
use serde_json::Value;
use tauri::Manager;
use windows::Foundation::Size;
use windows::Storage::Streams::{DataReader, RandomAccessStreamReference};
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};
use windows::UI::Notifications::{KnownNotificationBindings, NotificationKinds, UserNotification};

use super::activities::{self, Activity, BLUE};
use super::{Provider, now_ms};
use crate::hub::Hub;

pub const ID: &str = "notifications";
const ENABLED_KEY: &str = "module.notifications.enabled";
const POLL: Duration = Duration::from_secs(1);
/// Read even when the database looks unchanged, in case a change slips by.
const BACKSTOP: Duration = Duration::from_secs(60);
/// After sleep/resume many can arrive at once; only surface the newest few.
const MAX_BURST: usize = 3;
const MAX_HISTORY: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    /// Not registered yet: the island has no package identity.
    #[default]
    NoIdentity,
    /// Blocked in Windows Settings → Privacy → Notifications.
    Denied,
    Allowed,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: u32,
    pub app: String,
    pub aumid: String,
    pub logo: Option<String>,
    pub title: String,
    pub body: Option<String>,
    pub received_at: u64,
    pub read: bool,
    /// Arrived during Do Not Disturb: only listed in the tab.
    pub quiet: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct State {
    access: Access,
    items: Vec<Item>,
    /// Last error of the "enable" action (Developer Mode off, …).
    error: Option<String>,
}

struct Ctx {
    hub: Arc<Hub>,
    state: Mutex<State>,
}

impl Ctx {
    fn publish(&self) {
        let state = self.state.lock().unwrap().clone();
        self.hub.publish(ID, &state);
    }
}

#[derive(Default)]
pub struct NotificationsProvider {
    ctx: Mutex<Option<Arc<Ctx>>>,
}

impl Provider for NotificationsProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let ctx = Arc::new(Ctx {
            hub,
            state: Mutex::default(),
        });
        *self.ctx.lock().unwrap() = Some(ctx.clone());
        ctx.publish();
        std::thread::spawn(move || {
            package::refresh_assets();
            package::refresh_registration(ctx.hub.app());
            run(ctx)
        });
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        let ctx = self
            .ctx
            .lock()
            .unwrap()
            .clone()
            .ok_or("notifications not started")?;
        match action {
            "open" => {
                let id = payload.as_u64().unwrap_or_default() as u32;
                let item = {
                    let mut state = ctx.state.lock().unwrap();
                    let item = state.items.iter().find(|i| i.id == id).cloned();
                    state.items.retain(|i| i.id != id);
                    item
                };
                if let Some(item) = item {
                    open_app(&item.aumid);
                    if let Some(a) = activities::handle() {
                        a.remove(&activity_id(id));
                    }
                }
            }
            "markRead" => {
                for item in &mut ctx.state.lock().unwrap().items {
                    item.read = true;
                }
            }
            "clear" => ctx.state.lock().unwrap().items.clear(),
            // Put away without opening: one notification (an id) or an app's whole stack (ids).
            "dismiss" => {
                let ids = dismissed_ids(&payload);
                ctx.state
                    .lock()
                    .unwrap()
                    .items
                    .retain(|i| !ids.contains(&i.id));
                if let Some(a) = activities::handle() {
                    for id in &ids {
                        a.remove(&activity_id(*id));
                    }
                }
            }
            // Register the sparse package, then relaunch to pick up the identity.
            "enable" => match package::register(ctx.hub.app()) {
                Ok(()) => {
                    ctx.hub.app().restart();
                }
                Err(e) => {
                    log::warn!("notifications: package registration failed: {e}");
                    ctx.state.lock().unwrap().error = Some(e.clone());
                    ctx.publish();
                    return Err(e);
                }
            },
            "openPrivacy" => crate::settings::open_url("ms-settings:privacy-notifications"),
            "openDeveloper" => crate::settings::open_url("ms-settings:developers"),
            _ => return Err(format!("{ID}: unknown action '{action}'")),
        }
        ctx.publish();
        Ok(Value::Null)
    }
}

/// `dismiss`'s payload: one id, or a list of them.
fn dismissed_ids(payload: &Value) -> Vec<u32> {
    match payload {
        Value::Array(ids) => ids
            .iter()
            .filter_map(Value::as_u64)
            .map(|id| id as u32)
            .collect(),
        id => id.as_u64().map(|id| vec![id as u32]).unwrap_or_default(),
    }
}

fn run(ctx: Arc<Ctx>) {
    // The shell's app icons (`process::aumid_icon`) need COM on this thread.
    unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(
            None,
            windows::Win32::System::Com::COINIT_MULTITHREADED,
        );
    }
    let access = request_access();
    ctx.state.lock().unwrap().access = access;
    ctx.publish();
    if access != Access::Allowed {
        return;
    }
    let Ok(listener) = UserNotificationListener::Current() else {
        return;
    };

    // Don't replay what is already sitting in the Notification Center.
    let mut known: HashSet<u32> = toasts(&listener)
        .unwrap_or_default()
        .into_iter()
        .map(|(id, _)| id)
        .collect();
    let mut logos: HashMap<String, Option<String>> = HashMap::new();

    let store = store_files();
    let mut seen = store_stamp(&store);
    let mut read_at = Instant::now();

    loop {
        std::thread::sleep(POLL);
        if !enabled(&ctx) || !should_read(store_stamp(&store), seen, read_at.elapsed()) {
            continue;
        }
        let Ok(current) = toasts(&listener) else {
            continue;
        };
        // Reading writes the database too: only writes after this are news.
        seen = store_stamp(&store);
        read_at = Instant::now();
        let present: HashSet<u32> = current.iter().map(|(id, _)| *id).collect();

        let mut arrived: Vec<&(u32, UserNotification)> = current
            .iter()
            .filter(|(id, _)| !known.contains(id))
            .collect();
        arrived.sort_by_key(|(_, n)| n.CreationTime().map(|t| t.UniversalTime).unwrap_or(0));
        let skip = arrived.len().saturating_sub(MAX_BURST);
        known.extend(arrived.iter().map(|(id, _)| *id));
        for (_, n) in arrived.into_iter().skip(skip) {
            if let Some(item) = read_item(n, &mut logos) {
                show(&ctx, item);
            }
        }

        // Dismissed in the Notification Center (or by the app): drop it here too.
        let gone: Vec<u32> = known
            .iter()
            .copied()
            .filter(|id| !present.contains(id))
            .collect();
        if !gone.is_empty() {
            for id in &gone {
                known.remove(id);
                if let Some(a) = activities::handle() {
                    a.remove(&activity_id(*id));
                }
            }
            ctx.state
                .lock()
                .unwrap()
                .items
                .retain(|i| !gone.contains(&i.id));
            ctx.publish();
        }
    }
}

fn enabled(ctx: &Ctx) -> bool {
    ctx.hub
        .app()
        .state::<crate::settings::Settings>()
        .get(ENABLED_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

fn request_access() -> Access {
    if !package::has_identity() {
        return Access::NoIdentity;
    }
    let status = UserNotificationListener::Current().and_then(|l| l.RequestAccessAsync()?.join());
    match status {
        Ok(s) if s == UserNotificationListenerAccessStatus::Allowed => Access::Allowed,
        Ok(_) => Access::Denied,
        Err(e) => {
            log::warn!("notifications: {e}");
            Access::Unavailable
        }
    }
}

/// The notification service's database, written when a toast arrives or is
/// dismissed (and by our own reads). It isn't a documented API, so it only
/// decides when to read: if the files go missing, every poll reads.
fn store_files() -> Vec<PathBuf> {
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    let dir = PathBuf::from(local).join(r"Microsoft\Windows\Notifications");
    ["wpndatabase.db", "wpndatabase.db-wal"]
        .iter()
        .map(|f| dir.join(f))
        .collect()
}

/// Read when the database changed since the last read, when it can't be
/// watched, or when the backstop is due.
fn should_read(stamp: Option<SystemTime>, seen: Option<SystemTime>, since_read: Duration) -> bool {
    stamp.is_none() || stamp != seen || since_read >= BACKSTOP
}

/// When the notification database last changed.
fn store_stamp(files: &[PathBuf]) -> Option<SystemTime> {
    files
        .iter()
        .filter_map(|f| std::fs::metadata(f).and_then(|m| m.modified()).ok())
        .max()
}

/// The toasts in the Notification Center, with their ids (each read once:
/// every call on a toast is a cross-apartment hop into `wpnapps`).
fn toasts(
    listener: &UserNotificationListener,
) -> windows::core::Result<Vec<(u32, UserNotification)>> {
    let list = listener
        .GetNotificationsAsync(NotificationKinds::Toast)?
        .join()?;
    let mut items = vec![None; list.Size()? as usize];
    let got = list.GetMany(0, &mut items)? as usize;
    items.truncate(got);
    Ok(items
        .into_iter()
        .flatten()
        .filter_map(|n| Some((n.Id().ok()?, n)))
        .collect())
}

fn read_item(n: &UserNotification, logos: &mut HashMap<String, Option<String>>) -> Option<Item> {
    let id = n.Id().ok()?;
    // Some Win32 senders expose no AppInfo; show the text anyway.
    let (app, aumid, logo) = match n.AppInfo() {
        Ok(info) => {
            let aumid = info
                .AppUserModelId()
                .map(|s| s.to_string())
                .unwrap_or_default();
            let display = info.DisplayInfo().ok();
            let app = display
                .as_ref()
                .and_then(|d| d.DisplayName().ok())
                .map(|s| s.to_string())
                .unwrap_or_default();
            let key = if aumid.is_empty() { &app } else { &aumid };
            let logo = match logos.get(key) {
                Some(logo) => logo.clone(),
                None => {
                    // Store apps have a package logo; desktop apps (Discord,
                    // Chrome, Spotify…) don't, but the Start menu has their icon.
                    let logo = display
                        .and_then(|d| {
                            d.GetLogo(Size {
                                Width: 64.0,
                                Height: 64.0,
                            })
                            .ok()
                        })
                        .and_then(|r| read_image(&r))
                        .or_else(|| {
                            (!aumid.is_empty())
                                .then(|| crate::providers::process::aumid_icon(&aumid))
                                .flatten()
                        });
                    // A miss may be passing (the app still installing): try again next time.
                    if logo.is_some() {
                        logos.insert(key.clone(), logo.clone());
                    }
                    logo
                }
            };
            (app, aumid, logo)
        }
        Err(_) => (String::new(), String::new(), None),
    };
    // The package keeps its old display name until it is re-registered.
    if ["Dynamo", "Dynamic Island"]
        .iter()
        .any(|own| app.eq_ignore_ascii_case(own))
    {
        return None;
    }

    let texts: Vec<String> = n
        .Notification()
        .and_then(|n| n.Visual())
        .and_then(|v| v.GetBinding(&KnownNotificationBindings::ToastGeneric()?))
        .and_then(|b| b.GetTextElements())
        .map(|list| {
            (0..list.Size().unwrap_or(0))
                .filter_map(|i| list.GetAt(i).ok()?.Text().ok().map(|t| t.to_string()))
                .filter(|t| !t.trim().is_empty())
                .collect()
        })
        .unwrap_or_default();
    if texts.is_empty() && app.is_empty() {
        return None;
    }
    let title = texts.first().cloned().unwrap_or_else(|| app.clone());
    let body = (texts.len() > 1).then(|| texts[1..].join(" · "));
    Some(Item {
        id,
        app,
        aumid,
        logo,
        title,
        body,
        received_at: now_ms(),
        read: false,
        quiet: false,
    })
}

fn show(ctx: &Ctx, mut item: Item) {
    item.quiet = crate::dnd::active(ctx.hub.app());
    {
        let mut state = ctx.state.lock().unwrap();
        state.items.insert(0, item.clone());
        state.items.truncate(MAX_HISTORY);
    }
    ctx.publish();
    if item.quiet {
        return;
    }

    let Some(activities) = activities::handle() else {
        return;
    };
    let mut alert = Activity::alert(activity_id(item.id), "notification", Duration::from_secs(6));
    alert.caption = (!item.app.is_empty()).then(|| item.app.clone());
    alert.title = item.title;
    alert.subtitle = item.body;
    alert.image = item.logo;
    alert.icon = Some("bell".into());
    alert.color = Some(BLUE.into());
    alert.priority = 60;
    alert.expand = true;
    // Clicking the alert opens the app that sent it.
    alert.action = (!item.aumid.is_empty()).then(|| format!("shell:AppsFolder\\{}", item.aumid));
    activities.upsert(alert);
}

fn activity_id(id: u32) -> String {
    format!("notification.{id}")
}

/// Brings the sending app (WhatsApp, Teams…) to the front.
fn open_app(aumid: &str) {
    if aumid.is_empty() {
        return;
    }
    crate::settings::open_url(&format!("shell:AppsFolder\\{aumid}"));
}

fn read_image(reference: &RandomAccessStreamReference) -> Option<String> {
    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 2 * 1024 * 1024 {
        return None;
    }
    let mime = stream
        .ContentType()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).ok()?).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    let mime = if mime.is_empty() {
        "image/png".to_string()
    } else {
        mime
    };
    Some(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&buf)
    ))
}

#[cfg(test)]
mod tests {
    use super::{BACKSTOP, dismissed_ids, should_read};
    use serde_json::json;
    use std::time::{Duration, SystemTime};

    #[test]
    fn reads_only_when_the_store_changed() {
        let seen = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(100));
        let later = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(101));
        let soon = Duration::from_secs(5);
        assert!(!should_read(seen, seen, soon), "unchanged: skip");
        assert!(should_read(later, seen, soon), "a toast arrived or left");
        assert!(should_read(seen, seen, BACKSTOP), "backstop due");
        assert!(should_read(None, None, soon), "no store: every poll");
    }

    #[test]
    fn dismisses_one_or_a_stack() {
        assert_eq!(dismissed_ids(&json!(7)), vec![7]);
        assert_eq!(dismissed_ids(&json!([3, 4, 9])), vec![3, 4, 9]);
        assert!(dismissed_ids(&json!(null)).is_empty());
    }
}
