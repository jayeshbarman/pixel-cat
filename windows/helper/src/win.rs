//! Small Win32 helpers shared by the threads: output, the pointer, windows.

use std::io::Write;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::*;

use crate::proto::{Event, Rect};

/// One line to the app. If the app is gone there is nothing left to do.
pub fn emit(event: &Event) {
    let mut line = serde_json::to_string(event).unwrap_or_default();
    line.push('\n');
    let mut out = std::io::stdout().lock();
    if out.write_all(line.as_bytes()).and_then(|_| out.flush()).is_err() {
        std::process::exit(0);
    }
}

/// See real pixels on every display, whatever its scaling.
pub fn use_physical_pixels() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

/// `--parent PID`: the app itself, whose windows are not places to avoid.
pub fn parent_pid_from_args() -> u32 {
    let mut args = std::env::args();
    args.find(|a| a == "--parent");
    args.next().and_then(|pid| pid.parse().ok()).unwrap_or(0)
}

/// Move the pointer; returns where it really is afterwards.
pub fn move_pointer(x: i32, y: i32) -> Option<(i32, i32)> {
    let mut p = POINT::default();
    unsafe {
        let _ = SetCursorPos(x, y); // refused on the lock screen, for example
        GetCursorPos(&mut p).ok()?;
    }
    Some((p.x, p.y))
}

pub fn to_rect(r: RECT) -> Rect {
    Rect { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }
}

pub fn process_of(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
}

pub fn class_of(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

/// The window's visible frame (without the invisible resize border).
pub fn frame_of(hwnd: HWND) -> Option<Rect> {
    let mut r = RECT::default();
    unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut r as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
        .or_else(|_| GetWindowRect(hwnd, &mut r))
        .ok()?;
    }
    let rect = to_rect(r);
    (rect.width > 0 && rect.height > 0).then_some(rect)
}

fn is_desktop(class: &str) -> bool {
    matches!(class, "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
}

/// Is something fullscreen in front (a video, a game, a presentation)?
pub fn foreground_is_fullscreen() -> bool {
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if [QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE].contains(&state) {
                return true;
            }
        }
        let hwnd = GetForegroundWindow();
        let bare = [GetDesktopWindow(), GetShellWindow()].contains(&hwnd);
        if hwnd.is_invalid() || bare || is_desktop(&class_of(hwnd)) {
            return false;
        }
        // A maximized window can cover the screen too (hidden taskbar), but it
        // keeps its title bar; a fullscreen one drops it.
        if GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0 {
            return false;
        }
        let mut r = RECT::default();
        let mut m = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetWindowRect(hwnd, &mut r).is_err()
            || !GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut m).as_bool()
        {
            return false;
        }
        let s = m.rcMonitor;
        r.left <= s.left && r.top <= s.top && r.right >= s.right && r.bottom >= s.bottom
    }
}

/// Windows a person would call open: on screen, not minimized, not hidden on
/// another virtual desktop, not an overlay, not the desktop, not the cat's.
/// Front to back.
pub fn open_windows(app: u32, max: usize) -> Vec<HWND> {
    unsafe extern "system" fn collect(hwnd: HWND, found: LPARAM) -> BOOL {
        let found = unsafe { &mut *(found.0 as *mut Vec<HWND>) };
        found.push(hwnd);
        true.into()
    }
    let mut all: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut _ as isize));
    }
    all.into_iter().filter(|&hwnd| is_open_window(hwnd, app)).take(max).collect()
}

fn is_open_window(hwnd: HWND, app: u32) -> bool {
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return false;
        }
        let style = WINDOW_EX_STYLE(GetWindowLongW(hwnd, GWL_EXSTYLE) as u32);
        if style.contains(WS_EX_TOOLWINDOW)
            || style.contains(WS_EX_NOACTIVATE)
            || (style.contains(WS_EX_TRANSPARENT) && style.contains(WS_EX_LAYERED))
        {
            return false;
        }
        let mut cloaked = 0u32; // suspended Store apps, other virtual desktops
        let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
        if cloaked != 0 || GetWindowTextLengthW(hwnd) == 0 {
            return false;
        }
    }
    process_of(hwnd) != app && !is_desktop(&class_of(hwnd))
}
