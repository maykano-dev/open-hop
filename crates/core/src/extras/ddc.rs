//! DDC/CI monitor input switching (MCCS VCP code `0x60`).
//!
//! For desks where two computers share one monitor (e.g. PC on DisplayPort 1,
//! MacBook on USB-C), switching the active computer can also switch the
//! monitor's input source automatically.

use parking_lot::Mutex;
use std::time::{Duration, Instant};

/// Standard MCCS VCP 0x60 input source codes.
pub const INPUTS: &[(u8, &str)] = &[
    (15, "DisplayPort 1"),
    (16, "DisplayPort 2"),
    (17, "HDMI 1"),
    (18, "HDMI 2"),
    (27, "USB-C"),
    (3, "DVI 1"),
    (1, "VGA 1"),
];

pub fn input_label(code: u8) -> String {
    INPUTS.iter().find(|(c, _)| *c == code).map(|(_, l)| (*l).to_string()).unwrap_or_else(|| format!("Input 0x{code:02x}"))
}

/// Switch connected DDC/CI monitors to MCCS VCP 0x60 input `code` asynchronously.
/// Debounced so rapid hops don't flood the monitor's I2C bus.
pub fn switch_input(code: u8) {
    if code == 0 {
        return;
    }
    static LAST: Mutex<Option<(u8, Instant)>> = Mutex::new(None);
    {
        let mut g = LAST.lock();
        if let Some((prev, at)) = *g {
            if prev == code && at.elapsed() < Duration::from_secs(2) {
                return;
            }
        }
        *g = Some((code, Instant::now()));
    }
    let _ = std::thread::Builder::new().name("ddc-switch".into()).spawn(move || {
        log::info!("DDC/CI: switching monitor input to {} (0x{code:02x})", input_label(code));
        if let Err(e) = set_vcp_input(code) {
            log::debug!("DDC/CI input switch unavailable: {e}");
        }
    });
}

#[cfg(target_os = "linux")]
fn set_vcp_input(code: u8) -> Result<(), String> {
    let hex = format!("0x{code:02x}");
    let out = std::process::Command::new("ddcutil").args(["setvcp", "60", &hex]).output().map_err(|e| format!("ddcutil not found: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(target_os = "macos")]
fn set_vcp_input(code: u8) -> Result<(), String> {
    let s = code.to_string();
    // Try m1ddc (Apple Silicon) first, then ddcctl (Intel).
    if let Ok(out) = std::process::Command::new("m1ddc").args(["set", "input", &s]).output() {
        if out.status.success() {
            return Ok(());
        }
    }
    let out = std::process::Command::new("ddcctl").args(["-d", "1", "-i", &s]).output().map_err(|e| format!("m1ddc/ddcctl not found: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[cfg(windows)]
fn set_vcp_input(code: u8) -> Result<(), String> {
    use std::ffi::c_void;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct PhysicalMonitor {
        handle: *mut c_void,
        desc: [u16; 128],
    }

    #[link(name = "dxva2")]
    extern "system" {
        fn GetNumberOfPhysicalMonitorsFromHMONITOR(hmonitor: *mut c_void, count: *mut u32) -> i32;
        fn GetPhysicalMonitorsFromHMONITOR(hmonitor: *mut c_void, size: u32, array: *mut PhysicalMonitor) -> i32;
        fn SetVCPFeature(hmonitor: *mut c_void, vcp_code: u8, new_value: u32) -> i32;
        fn DestroyPhysicalMonitors(size: u32, array: *const PhysicalMonitor) -> i32;
    }

    unsafe extern "system" fn each(hmon: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let v = &mut *(data.0 as *mut Vec<*mut c_void>);
        v.push(hmon.0 as *mut c_void);
        BOOL(1)
    }

    let mut monitors: Vec<*mut c_void> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut monitors as *mut Vec<*mut c_void> as isize));
    }
    let mut switched = false;
    for hmon in monitors {
        unsafe {
            let mut count = 0u32;
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count) == 0 || count == 0 {
                continue;
            }
            let mut arr = vec![PhysicalMonitor { handle: std::ptr::null_mut(), desc: [0u16; 128] }; count as usize];
            if GetPhysicalMonitorsFromHMONITOR(hmon, count, arr.as_mut_ptr()) != 0 {
                for pm in &arr {
                    if SetVCPFeature(pm.handle, 0x60, code as u32) != 0 {
                        switched = true;
                    }
                }
                let _ = DestroyPhysicalMonitors(count, arr.as_ptr());
            }
        }
    }
    if switched {
        Ok(())
    } else {
        Err("no DDC/CI monitor accepted VCP 0x60".into())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn set_vcp_input(_code: u8) -> Result<(), String> {
    Err("unsupported platform".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_known_and_custom_inputs() {
        assert_eq!(input_label(15), "DisplayPort 1");
        assert_eq!(input_label(17), "HDMI 1");
        assert_eq!(input_label(27), "USB-C");
        assert_eq!(input_label(0x1f), "Input 0x1f");
    }
}
