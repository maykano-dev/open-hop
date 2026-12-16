//! Linux Wayland input capture via `/dev/input/event*` (`evdev` + `EVIOCGRAB`)
//! paired with desktop pointer tracking (OpenHop's GNOME Shell helper, with
//! XWayland fallback).
//!
//! While the pointer is on this computer, physical devices are NOT grabbed —
//! OpenHop only watches pointer coordinates to detect screen edges. The moment
//! the pointer hops onto another screen, OpenHop takes exclusive `EVIOCGRAB`
//! on the physical mice, touchpads, and keyboards so Wayland apps receive
//! nothing while OpenHop forwards raw relative motion, touchpad gestures,
//! clicks, scrolling, and keystrokes. Returning home immediately ungrabs every
//! device and places the pointer at the entry edge via `uinput`.

use super::linux_uinput::UinputInjector;
use super::{Capture, Injector, InputEvent};
use crate::keys;
use crate::protocol::{MouseButton, Rect};
use anyhow::{bail, Result};
use crossbeam_channel::{Receiver, Sender};
use evdev::{AbsoluteAxisCode, Device, EventType, KeyCode, RelativeAxisCode};
use parking_lot::Mutex;
use std::collections::HashSet;
use std::os::fd::AsRawFd;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

static LAST_X: AtomicI32 = AtomicI32::new(i32::MIN);
static LAST_Y: AtomicI32 = AtomicI32::new(i32::MIN);

fn store_pointer_pos(x: i32, y: i32) {
    LAST_X.store(x, Ordering::Relaxed);
    LAST_Y.store(y, Ordering::Relaxed);
}

/// Last known pointer position tracked by `WaylandCapture` (GNOME Shell helper
/// when active, or passive `/dev/input/event*` tracking otherwise).
pub fn last_pointer_pos() -> Option<(i32, i32)> {
    let x = LAST_X.load(Ordering::Relaxed);
    let y = LAST_Y.load(Ordering::Relaxed);
    (x != i32::MIN && y != i32::MIN).then_some((x, y))
}

const BTN_LEFT: u16 = 0x110;
const BTN_RIGHT: u16 = 0x111;
const BTN_MIDDLE: u16 = 0x112;
const BTN_SIDE: u16 = 0x113;
const BTN_EXTRA: u16 = 0x114;
const BTN_TOUCH: u16 = 0x14a;
const BTN_TOOL_FINGER: u16 = 0x145;
const BTN_TOOL_DOUBLETAP: u16 = 0x14d;

enum Cmd {
    Grab(Sender<bool>),
    Release(i32, i32),
    Reset,
}

/// Converts absolute touchpad reports (`ABS_MT_POSITION_X/Y` or `ABS_X/Y`) into
/// smooth relative mouse deltas (1 finger) or hi-res scroll (2 fingers).
struct TouchpadState {
    scale_x: f32,
    scale_y: f32,
    touching: bool,
    two_finger: bool,
    slot: i32,
    last_x: Option<i32>,
    last_y: Option<i32>,
    cur_x: Option<i32>,
    cur_y: Option<i32>,
    rem_x: f32,
    rem_y: f32,
}

impl TouchpadState {
    fn new(span_x: i32, span_y: i32) -> Self {
        // Map full touchpad width (~100 mm) to ~1400 px so pointer speed feels natural.
        let scale_x = 1400.0 / span_x.max(1) as f32;
        let scale_y = 900.0 / span_y.max(1) as f32;
        Self {
            scale_x,
            scale_y,
            touching: false,
            two_finger: false,
            slot: 0,
            last_x: None,
            last_y: None,
            cur_x: None,
            cur_y: None,
            rem_x: 0.0,
            rem_y: 0.0,
        }
    }

    fn reset_finger(&mut self) {
        self.last_x = None;
        self.last_y = None;
        self.cur_x = None;
        self.cur_y = None;
        self.rem_x = 0.0;
        self.rem_y = 0.0;
    }

    fn on_key(&mut self, code: u16, value: i32) {
        match code {
            BTN_TOUCH | BTN_TOOL_FINGER => {
                if value == 0 {
                    self.touching = false;
                    self.reset_finger();
                } else {
                    self.touching = true;
                }
            }
            BTN_TOOL_DOUBLETAP => {
                let was = self.two_finger;
                self.two_finger = value != 0;
                if was != self.two_finger {
                    self.reset_finger();
                }
            }
            _ => {}
        }
    }

    fn on_abs(&mut self, code: u16, value: i32) {
        if code == AbsoluteAxisCode::ABS_MT_SLOT.0 {
            self.slot = value;
        } else if code == AbsoluteAxisCode::ABS_MT_TRACKING_ID.0 && self.slot == 0 {
            if value < 0 {
                self.touching = false;
                self.reset_finger();
            } else {
                self.touching = true;
                self.reset_finger();
            }
        } else if (code == AbsoluteAxisCode::ABS_MT_POSITION_X.0 && self.slot == 0) || code == AbsoluteAxisCode::ABS_X.0 {
            self.cur_x = Some(value);
        } else if (code == AbsoluteAxisCode::ABS_MT_POSITION_Y.0 && self.slot == 0) || code == AbsoluteAxisCode::ABS_Y.0 {
            self.cur_y = Some(value);
        }
    }

    /// Flush on `EV_SYN`: returns an `InputEvent::Delta` or `InputEvent::Wheel`.
    fn flush(&mut self) -> Option<InputEvent> {
        let (cx, cy) = (self.cur_x?, self.cur_y?);
        let (lx, ly) = match (self.last_x, self.last_y) {
            (Some(lx), Some(ly)) => (lx, ly),
            _ => {
                self.last_x = Some(cx);
                self.last_y = Some(cy);
                return None;
            }
        };
        self.last_x = Some(cx);
        self.last_y = Some(cy);
        let raw_dx = (cx - lx) as f32 * self.scale_x + self.rem_x;
        let raw_dy = (cy - ly) as f32 * self.scale_y + self.rem_y;
        let dx = raw_dx.trunc() as i32;
        let dy = raw_dy.trunc() as i32;
        self.rem_x = raw_dx - dx as f32;
        self.rem_y = raw_dy - dy as f32;
        if dx == 0 && dy == 0 {
            return None;
        }
        if self.two_finger {
            // Convert touchpad drag into 1/120-notch scroll units.
            Some(InputEvent::Wheel { dx: dx * 3, dy: -dy * 3 })
        } else {
            Some(InputEvent::Delta { dx, dy })
        }
    }
}

struct GrabbedDev {
    dev: Device,
    has_hi_res_wheel: bool,
    has_hi_res_hwheel: bool,
    touchpad: Option<TouchpadState>,
}

fn is_ignored_name(name: &str) -> bool {
    name.starts_with("OpenHop ")
        || ["Power Button", "Sleep Button", "Video Bus", "Lid Switch", "PC Speaker", "HD-Audio", "HDA "]
            .iter()
            .any(|p| name.contains(p))
}

fn classify_device(dev: &Device) -> (bool, bool, bool) {
    let has_rel_ptr = dev
        .supported_relative_axes()
        .map(|a| a.contains(RelativeAxisCode::REL_X) && a.contains(RelativeAxisCode::REL_Y))
        .unwrap_or(false);
    let has_touchpad = dev
        .supported_absolute_axes()
        .map(|a| {
            (a.contains(AbsoluteAxisCode::ABS_MT_POSITION_X) && a.contains(AbsoluteAxisCode::ABS_MT_POSITION_Y))
                || (a.contains(AbsoluteAxisCode::ABS_X)
                    && a.contains(AbsoluteAxisCode::ABS_Y)
                    && dev.supported_keys().map(|k| k.contains(KeyCode::new(BTN_TOOL_FINGER))).unwrap_or(false))
        })
        .unwrap_or(false);
    let has_keyboard = dev
        .supported_keys()
        .map(|k| k.contains(KeyCode::KEY_A) && k.contains(KeyCode::KEY_ENTER) && k.contains(KeyCode::KEY_SPACE))
        .unwrap_or(false);
    (has_rel_ptr, has_touchpad, has_keyboard)
}

/// Returns how many readable physical pointer/keyboard `/dev/input/event*`
/// devices are accessible to this process.
pub fn probe_readable_devices() -> (usize, usize) {
    let Ok(entries) = std::fs::read_dir("/dev/input") else {
        return (0, 0);
    };
    let (mut ptrs, mut kbds) = (0, 0);
    for entry in entries.flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with("event") {
            continue;
        }
        let Ok(dev) = Device::open(entry.path()) else {
            continue;
        };
        if is_ignored_name(dev.name().unwrap_or("")) {
            continue;
        }
        let (rel, tp, kbd) = classify_device(&dev);
        if rel || tp {
            ptrs += 1;
        }
        if kbd {
            kbds += 1;
        }
    }
    (ptrs, kbds)
}

fn open_input_device(path: &Path, grab: bool, include_keyboard: bool) -> Option<(GrabbedDev, bool)> {
    let mut dev = Device::open(path).ok()?;
    if is_ignored_name(dev.name().unwrap_or("")) {
        return None;
    }
    let (rel, tp, kbd) = classify_device(&dev);
    let is_pointer = rel || tp;
    if !is_pointer && !(include_keyboard && kbd) {
        return None;
    }
    dev.set_nonblocking(true).ok()?;
    if grab && dev.grab().is_err() {
        return None;
    }
    let has_hi_res_wheel = dev.supported_relative_axes().map(|a| a.contains(RelativeAxisCode::REL_WHEEL_HI_RES)).unwrap_or(false);
    let has_hi_res_hwheel = dev.supported_relative_axes().map(|a| a.contains(RelativeAxisCode::REL_HWHEEL_HI_RES)).unwrap_or(false);
    let touchpad = if tp && !rel {
        let (sx, sy) = dev
            .get_abs_state()
            .ok()
            .map(|st| {
                let ax = st[AbsoluteAxisCode::ABS_MT_POSITION_X.0 as usize];
                let ay = st[AbsoluteAxisCode::ABS_MT_POSITION_Y.0 as usize];
                let sx = (ax.maximum - ax.minimum).max(st[AbsoluteAxisCode::ABS_X.0 as usize].maximum - st[AbsoluteAxisCode::ABS_X.0 as usize].minimum);
                let sy = (ay.maximum - ay.minimum).max(st[AbsoluteAxisCode::ABS_Y.0 as usize].maximum - st[AbsoluteAxisCode::ABS_Y.0 as usize].minimum);
                (sx.max(1), sy.max(1))
            })
            .unwrap_or((3000, 2000));
        Some(TouchpadState::new(sx, sy))
    } else {
        None
    };
    Some((GrabbedDev { dev, has_hi_res_wheel, has_hi_res_hwheel, touchpad }, is_pointer))
}

fn open_passive_pointers() -> Vec<GrabbedDev> {
    let Ok(entries) = std::fs::read_dir("/dev/input") else {
        return vec![];
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let fname = entry.file_name();
        if !fname.to_string_lossy().starts_with("event") {
            continue;
        }
        if let Some((dev, true)) = open_input_device(&entry.path(), false, false) {
            out.push(dev);
        }
    }
    out
}

fn grab_all_physical() -> Vec<GrabbedDev> {
    let Ok(entries) = std::fs::read_dir("/dev/input") else {
        return vec![];
    };
    let mut grabbed = Vec::new();
    let mut any_pointer = false;
    for entry in entries.flatten() {
        let fname = entry.file_name();
        if !fname.to_string_lossy().starts_with("event") {
            continue;
        }
        if let Some((dev, is_pointer)) = open_input_device(&entry.path(), true, true) {
            if is_pointer {
                any_pointer = true;
            }
            grabbed.push(dev);
        }
    }
    if !any_pointer {
        ungrab_all(&mut grabbed);
    }
    grabbed
}

fn ungrab_all(devs: &mut Vec<GrabbedDev>) {
    for d in devs.iter_mut() {
        let _ = d.dev.ungrab();
    }
    devs.clear();
}

/// Advance a passively tracked Wayland cursor by raw `(dx, dy)` deltas inside
/// `rect`. Returns `(clamped_pos, pushed_against_edge)`.
fn advance_passive_cursor(rect: Rect, pos: (i32, i32), dx: i32, dy: i32) -> ((i32, i32), bool) {
    let max_x = rect.x + rect.w.max(1) - 1;
    let max_y = rect.y + rect.h.max(1) - 1;
    let rx = pos.0.saturating_add(dx);
    let ry = pos.1.saturating_add(dy);
    let pushed = rx < rect.x || rx > max_x || ry < rect.y || ry > max_y;
    ((rx.clamp(rect.x, max_x), ry.clamp(rect.y, max_y)), pushed)
}

/// Wait up to `timeout_ms` on passive (ungrabbed) pointer devices and return
/// accumulated `(dx, dy)` motion.
fn poll_passive_deltas(devs: &mut Vec<GrabbedDev>, timeout_ms: i32) -> (i32, i32) {
    if devs.is_empty() {
        std::thread::sleep(Duration::from_millis(timeout_ms.max(1) as u64));
        return (0, 0);
    }
    let mut pfds: Vec<libc::pollfd> = devs
        .iter()
        .map(|g| libc::pollfd { fd: g.dev.as_raw_fd(), events: libc::POLLIN, revents: 0 })
        .collect();
    let ready = unsafe { libc::poll(pfds.as_mut_ptr(), pfds.len() as libc::nfds_t, timeout_ms) };
    if ready <= 0 {
        return (0, 0);
    }
    let mut dx = 0i32;
    let mut dy = 0i32;
    let mut remove = Vec::new();
    for (idx, g) in devs.iter_mut().enumerate() {
        if pfds[idx].revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL) != 0 {
            remove.push(idx);
            continue;
        }
        if pfds[idx].revents & libc::POLLIN == 0 {
            continue;
        }
        match g.dev.fetch_events() {
            Ok(events) => {
                for ev in events {
                    match ev.event_type() {
                        EventType::RELATIVE => {
                            let code = ev.code();
                            let val = ev.value();
                            if code == RelativeAxisCode::REL_X.0 {
                                dx += val;
                            } else if code == RelativeAxisCode::REL_Y.0 {
                                dy += val;
                            }
                        }
                        EventType::ABSOLUTE => {
                            if let Some(tp) = g.touchpad.as_mut() {
                                tp.on_abs(ev.code(), ev.value());
                            }
                        }
                        EventType::KEY => {
                            if let Some(tp) = g.touchpad.as_mut() {
                                tp.on_key(ev.code(), ev.value());
                            }
                        }
                        EventType::SYNCHRONIZATION => {
                            if let Some(tp) = g.touchpad.as_mut() {
                                if let Some(InputEvent::Delta { dx: tdx, dy: tdy }) = tp.flush() {
                                    dx += tdx;
                                    dy += tdy;
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            Err(_) => remove.push(idx),
        }
    }
    for idx in remove.into_iter().rev() {
        devs.remove(idx);
    }
    (dx, dy)
}

fn current_rect(override_screen: Option<Rect>, fallback: Rect) -> Rect {
    override_screen.or_else(super::linux_x11::root_rect).unwrap_or(fallback)
}

pub struct WaylandCapture {
    cmd: Sender<Cmd>,
    screen: Arc<Mutex<Rect>>,
    alive: Arc<AtomicBool>,
}

impl WaylandCapture {
    pub fn start(tx: Sender<InputEvent>, override_screen: Option<Rect>) -> Result<WaylandCapture> {
        let (ptrs, kbds) = probe_readable_devices();
        if ptrs == 0 {
            bail!(
                "Wayland capture needs read access to /dev/input/event* (found {ptrs} pointer(s), {kbds} keyboard(s)). \
                 Install the OpenHop .deb/.rpm or add yourself to the 'input' group and log out and back in."
            );
        }
        let rect = current_rect(override_screen, Rect { x: 0, y: 0, w: 1920, h: 1080 });
        log::info!("Wayland native input capture ready ({ptrs} pointer(s), {kbds} keyboard(s), {}x{})", rect.w, rect.h);
        let (cmd_tx, cmd_rx) = crossbeam_channel::unbounded();
        let screen = Arc::new(Mutex::new(rect));
        let alive = Arc::new(AtomicBool::new(true));
        let screen_ref = screen.clone();
        let alive_ref = alive.clone();
        std::thread::Builder::new().name("wayland-capture".into()).spawn(move || {
            capture_loop(rect, override_screen, &screen_ref, &tx, &cmd_rx);
            alive_ref.store(false, Ordering::SeqCst);
        })?;
        Ok(WaylandCapture { cmd: cmd_tx, screen, alive })
    }
}

impl Capture for WaylandCapture {
    fn is_alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }
    fn reset(&self) {
        let _ = self.cmd.send(Cmd::Reset);
    }
    fn grab(&self) -> bool {
        if !self.is_alive() {
            return false;
        }
        let (tx, rx) = crossbeam_channel::bounded(1);
        if self.cmd.send(Cmd::Grab(tx)).is_err() {
            return false;
        }
        rx.recv_timeout(Duration::from_secs(2)).unwrap_or(false)
    }
    fn release(&self, x: i32, y: i32) {
        let _ = self.cmd.send(Cmd::Release(x, y));
    }
    fn screen(&self) -> Rect {
        *self.screen.lock()
    }
}

fn button_from_evdev(code: u16) -> Option<MouseButton> {
    match code {
        BTN_LEFT => Some(MouseButton::Left),
        BTN_RIGHT => Some(MouseButton::Right),
        BTN_MIDDLE => Some(MouseButton::Middle),
        BTN_SIDE => Some(MouseButton::Back),
        BTN_EXTRA => Some(MouseButton::Forward),
        _ => None,
    }
}

fn is_failsafe_reset(held_hid: &HashSet<u16>, key: u16) -> bool {
    let any = |a: u16, b: u16| held_hid.contains(&a) || held_hid.contains(&b);
    key == 0x15 && any(0xE0, 0xE4) && any(0xE2, 0xE6) && any(0xE1, 0xE5)
}

fn capture_loop(mut rect: Rect, override_screen: Option<Rect>, screen_out: &Arc<Mutex<Rect>>, tx: &Sender<InputEvent>, cmd_rx: &Receiver<Cmd>) {
    let mut grabbed: Vec<GrabbedDev> = Vec::new();
    let mut passive: Vec<GrabbedDev> = open_passive_pointers();
    let mut held_hid: HashSet<u16> = HashSet::new();
    let mut warper: Option<UinputInjector> = None;
    let mut tracked_pos = crate::wins::gnome::pointer().map(|(x, y, _)| (x, y)).unwrap_or_else(|| rect.center());
    store_pointer_pos(tracked_pos.0, tracked_pos.1);
    let mut last_pos = (i32::MIN, i32::MIN);
    let mut last_geo = Instant::now();
    let mut last_rescan = Instant::now();
    let mut gnome_retry_at = Instant::now();

    loop {
        // Process commands from the engine.
        loop {
            match cmd_rx.try_recv() {
                Ok(Cmd::Grab(reply)) => {
                    rect = current_rect(override_screen, rect);
                    *screen_out.lock() = rect;
                    if grabbed.is_empty() {
                        passive.clear();
                        grabbed = grab_all_physical();
                    }
                    held_hid.clear();
                    let ok = !grabbed.is_empty();
                    if ok {
                        log::debug!("Wayland evdev grabbed {} input device(s)", grabbed.len());
                    } else {
                        log::warn!("Wayland evdev grab failed (no grabbable pointer device)");
                        passive = open_passive_pointers();
                    }
                    let _ = reply.send(ok);
                }
                Ok(Cmd::Release(x, y)) => {
                    ungrab_all(&mut grabbed);
                    held_hid.clear();
                    if warper.is_none() {
                        warper = UinputInjector::new(rect, override_screen).ok();
                    }
                    if let Some(w) = warper.as_mut() {
                        let _ = w.move_to(x, y);
                    }
                    tracked_pos = (x, y);
                    store_pointer_pos(x, y);
                    last_pos = (x, y);
                    if passive.is_empty() {
                        passive = open_passive_pointers();
                        last_rescan = Instant::now();
                    }
                }
                Ok(Cmd::Reset) => {
                    ungrab_all(&mut grabbed);
                    held_hid.clear();
                    rect = current_rect(override_screen, rect);
                    *screen_out.lock() = rect;
                    passive = open_passive_pointers();
                    last_rescan = Instant::now();
                }
                Err(crossbeam_channel::TryRecvError::Empty) => break,
                Err(crossbeam_channel::TryRecvError::Disconnected) => {
                    ungrab_all(&mut grabbed);
                    return;
                }
            }
        }

        if grabbed.is_empty() {
            // Ungrabbed: track pointer position for edge detection using
            // GNOME Shell's D-Bus helper when active, with passive /dev/input
            // mouse & touchpad tracking as a compositor-independent fallback
            // (works on GNOME without the extension, KDE, Sway, Hyprland, etc.).
            if last_geo.elapsed() >= Duration::from_secs(2) {
                last_geo = Instant::now();
                let next = current_rect(override_screen, rect);
                if next != rect {
                    rect = next;
                    *screen_out.lock() = rect;
                }
            }
            if last_rescan.elapsed() >= Duration::from_secs(5) {
                last_rescan = Instant::now();
                let (ptrs, _) = probe_readable_devices();
                if ptrs != passive.len() {
                    passive = open_passive_pointers();
                }
            }
            let (dx, dy) = poll_passive_deltas(&mut passive, 6);
            let gnome_pos = if Instant::now() >= gnome_retry_at {
                match crate::wins::gnome::pointer() {
                    Some((gx, gy, _)) => Some((gx, gy)),
                    None => {
                        gnome_retry_at = Instant::now() + Duration::from_secs(3);
                        None
                    }
                }
            } else {
                None
            };
            if let Some((gx, gy)) = gnome_pos {
                tracked_pos = (gx, gy);
                store_pointer_pos(gx, gy);
                if tracked_pos != last_pos {
                    last_pos = tracked_pos;
                    let _ = tx.try_send(InputEvent::LocalMove { x: gx, y: gy });
                }
            } else if dx != 0 || dy != 0 {
                let (next_pos, pushed_edge) = advance_passive_cursor(rect, tracked_pos, dx, dy);
                tracked_pos = next_pos;
                store_pointer_pos(tracked_pos.0, tracked_pos.1);
                if tracked_pos != last_pos || pushed_edge {
                    last_pos = tracked_pos;
                    let _ = tx.try_send(InputEvent::LocalMove { x: tracked_pos.0, y: tracked_pos.1 });
                }
            }
            continue;
        }

        // Grabbed: wait briefly via poll(2) across all grabbed evdev fds.
        let mut pfds: Vec<libc::pollfd> = grabbed
            .iter()
            .map(|g| libc::pollfd { fd: g.dev.as_raw_fd(), events: libc::POLLIN, revents: 0 })
            .collect();
        let ready = unsafe { libc::poll(pfds.as_mut_ptr(), pfds.len() as libc::nfds_t, 4) };
        if ready <= 0 {
            continue;
        }

        let mut emergency_release = false;
        let mut remove_indices = Vec::new();
        for (idx, g) in grabbed.iter_mut().enumerate() {
            if pfds[idx].revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL) != 0 {
                remove_indices.push(idx);
                continue;
            }
            if pfds[idx].revents & libc::POLLIN == 0 {
                continue;
            }
            let mut rel_dx = 0i32;
            let mut rel_dy = 0i32;
            let mut wheel_dx = 0i32;
            let mut wheel_dy = 0i32;
            match g.dev.fetch_events() {
                Ok(events) => {
                    for ev in events {
                        match ev.event_type() {
                            EventType::RELATIVE => {
                                let code = ev.code();
                                let val = ev.value();
                                if code == RelativeAxisCode::REL_X.0 {
                                    rel_dx += val;
                                } else if code == RelativeAxisCode::REL_Y.0 {
                                    rel_dy += val;
                                } else if code == RelativeAxisCode::REL_WHEEL_HI_RES.0 {
                                    wheel_dy += val;
                                } else if code == RelativeAxisCode::REL_HWHEEL_HI_RES.0 {
                                    wheel_dx += val;
                                } else if code == RelativeAxisCode::REL_WHEEL.0 && !g.has_hi_res_wheel {
                                    wheel_dy += val * 120;
                                } else if code == RelativeAxisCode::REL_HWHEEL.0 && !g.has_hi_res_hwheel {
                                    wheel_dx += val * 120;
                                }
                            }
                            EventType::ABSOLUTE => {
                                if let Some(tp) = g.touchpad.as_mut() {
                                    tp.on_abs(ev.code(), ev.value());
                                }
                            }
                            EventType::SYNCHRONIZATION => {
                                if let Some(tp) = g.touchpad.as_mut() {
                                    if let Some(ie) = tp.flush() {
                                        let _ = tx.try_send(ie);
                                    }
                                }
                            }
                            EventType::KEY => {
                                let code = ev.code();
                                let val = ev.value();
                                if let Some(tp) = g.touchpad.as_mut() {
                                    tp.on_key(code, val);
                                }
                                if let Some(btn) = button_from_evdev(code) {
                                    if val == 0 || val == 1 {
                                        // Flush motion before button press/release so clicks land accurately.
                                        if rel_dx != 0 || rel_dy != 0 {
                                            let _ = tx.try_send(InputEvent::Delta { dx: rel_dx, dy: rel_dy });
                                            rel_dx = 0;
                                            rel_dy = 0;
                                        }
                                        let _ = tx.try_send(InputEvent::Button { button: btn, down: val == 1 });
                                    }
                                } else if val == 0 || val == 1 {
                                    // Ignore kernel auto-repeat (val == 2); the remote OS repeats on its own.
                                    if let Some(hid) = keys::hid_from_evdev(code) {
                                        let down = val == 1;
                                        if down {
                                            if is_failsafe_reset(&held_hid, hid) {
                                                emergency_release = true;
                                                break;
                                            }
                                            held_hid.insert(hid);
                                        } else {
                                            held_hid.remove(&hid);
                                        }
                                        let _ = tx.try_send(InputEvent::Key { key: hid, down });
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                Err(e) => {
                    log::debug!("evdev device error ({e}); detaching");
                    remove_indices.push(idx);
                }
            }
            if rel_dx != 0 || rel_dy != 0 {
                let _ = tx.try_send(InputEvent::Delta { dx: rel_dx, dy: rel_dy });
            }
            if wheel_dx != 0 || wheel_dy != 0 {
                let _ = tx.try_send(InputEvent::Wheel { dx: wheel_dx, dy: wheel_dy });
            }
            if emergency_release {
                break;
            }
        }
        for idx in remove_indices.into_iter().rev() {
            let mut d = grabbed.remove(idx);
            let _ = d.dev.ungrab();
        }
        if emergency_release {
            log::warn!("Wayland evdev emergency ungrab triggered via Ctrl+Alt+Shift+R");
            ungrab_all(&mut grabbed);
            held_hid.clear();
            let (cx, cy) = rect.center();
            tracked_pos = (cx, cy);
            store_pointer_pos(cx, cy);
            passive = open_passive_pointers();
            let _ = tx.try_send(InputEvent::LocalMove { x: cx, y: cy });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn touchpad_translates_single_finger_and_two_finger_scroll() {
        let mut tp = TouchpadState::new(1400, 900);
        tp.on_key(BTN_TOUCH, 1);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_X.0, 100);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_Y.0, 200);
        assert_eq!(tp.flush(), None); // first sample establishes baseline
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_X.0, 110);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_Y.0, 195);
        assert_eq!(tp.flush(), Some(InputEvent::Delta { dx: 10, dy: -5 }));

        // Switch to two-finger scroll: first sample resets baseline, next emits Wheel.
        tp.on_key(BTN_TOOL_DOUBLETAP, 1);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_X.0, 200);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_Y.0, 200);
        assert_eq!(tp.flush(), None);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_X.0, 200);
        tp.on_abs(AbsoluteAxisCode::ABS_MT_POSITION_Y.0, 220);
        assert_eq!(tp.flush(), Some(InputEvent::Wheel { dx: 0, dy: -60 }));
    }

    #[test]
    fn ignored_virtual_and_system_devices() {
        assert!(is_ignored_name("OpenHop virtual pointer"));
        assert!(is_ignored_name("OpenHop virtual keyboard"));
        assert!(!is_ignored_name("Logitech MX Master 3S"));
        assert!(!is_ignored_name("DELL0A20:00 06CB:CE65 Touchpad"));
    }

    #[test]
    fn passive_cursor_clamps_and_detects_edge_push() {
        let r = Rect { x: 0, y: 0, w: 1920, h: 1080 };
        assert_eq!(advance_passive_cursor(r, (960, 540), -100, 20), ((860, 560), false));
        assert_eq!(advance_passive_cursor(r, (10, 540), -25, 0), ((0, 540), true));
        assert_eq!(advance_passive_cursor(r, (0, 540), -5, 0), ((0, 540), true));
        assert_eq!(advance_passive_cursor(r, (1910, 540), 20, 0), ((1919, 540), true));
    }
}
