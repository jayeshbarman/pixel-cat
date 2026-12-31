//! Hears the keyboard and the mouse buttons through Raw Input. Unlike a
//! keyboard hook this only gets a copy of each event, so it can neither delay
//! nor change what the human types.
//!
//! Of a key press, two facts are kept: that there was one, and whether it
//! types text (keys.rs). The key itself is dropped right here.

use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::SyncSender;

use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetTickCount64;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::Input::*;
use windows::Win32::UI::WindowsAndMessaging::*;

use crate::keys::{is_typing, Mods};
use crate::proto::Event;
use crate::win::{emit, foreground_is_fullscreen};

const POLL_MS: u32 = 250;
/// Repeats within this time add nothing: the app looks every 100 ms.
const QUIET_MS: u64 = 50;
/// Input this soon after our own move or a heard event is already explained.
const EXPLAINED_MS: u64 = 600;

static OWN_MOVE: AtomicU64 = AtomicU64::new(0);

fn now() -> u64 {
    unsafe { GetTickCount64() }
}

/// The app is about to have us move the pointer.
pub fn note_own_move() {
    OWN_MOVE.store(now(), Ordering::Relaxed);
}

struct Listener {
    typed: SyncSender<()>,
    last_key: u64,
    last_mouse: u64,
    last_heard: u64,
    last_input: u32,
    fullscreen: Option<bool>,
}

thread_local! {
    static LISTENER: RefCell<Option<Listener>> = const { RefCell::new(None) };
}

/// `typed` gets a message for every typing key; `listening` one when set up.
pub fn run(typed: SyncSender<()>, listening: SyncSender<()>) {
    LISTENER.set(Some(Listener {
        typed,
        last_key: 0,
        last_mouse: 0,
        last_heard: 0,
        last_input: last_input().unwrap_or(0),
        fullscreen: None,
    }));
    if let Err(e) = unsafe { listen() } {
        // Without ears the cat could grab the pointer from someone typing.
        // The app treats this as a missing helper and tries again later.
        eprintln!("cannot hear the keyboard: {e}");
        std::process::exit(1);
    }
    let _ = listening.send(());
    let mut msg = MSG::default();
    unsafe {
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            DispatchMessageW(&msg);
        }
    }
}

unsafe fn listen() -> windows::core::Result<()> {
    unsafe {
        let class = WNDCLASSW {
            lpfnWndProc: Some(on_message),
            hInstance: GetModuleHandleW(None)?.into(),
            lpszClassName: w!("PixelCatHelper"),
            ..Default::default()
        };
        RegisterClassW(&class);
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class.lpszClassName,
            w!(""),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE), // never on screen
            None,
            Some(class.hInstance),
            None,
        )?;
        SetTimer(Some(hwnd), 1, POLL_MS, None);
        let device = |usage| RAWINPUTDEVICE {
            usUsagePage: 1, // generic desktop
            usUsage: usage,
            dwFlags: RIDEV_INPUTSINK, // also while other windows are in front
            hwndTarget: hwnd,
        };
        const MOUSE: u16 = 2;
        const KEYBOARD: u16 = 6;
        RegisterRawInputDevices(
            &[device(MOUSE), device(KEYBOARD)],
            std::mem::size_of::<RAWINPUTDEVICE>() as u32,
        )
    }
}

unsafe extern "system" fn on_message(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    LISTENER.with_borrow_mut(|listener| {
        if let Some(l) = listener {
            match msg {
                WM_INPUT => unsafe { l.on_raw_input(HRAWINPUT(lp.0 as *mut _)) },
                WM_TIMER => l.on_poll(),
                _ => {}
            }
        }
    });
    unsafe { DefWindowProcW(hwnd, msg, wp, lp) }
}

impl Listener {
    unsafe fn on_raw_input(&mut self, handle: HRAWINPUT) {
        let mut raw = RAWINPUT::default();
        let mut size = std::mem::size_of::<RAWINPUT>() as u32;
        let header = std::mem::size_of::<RAWINPUTHEADER>() as u32;
        let read = unsafe {
            GetRawInputData(handle, RID_INPUT, Some(&mut raw as *mut _ as *mut _), &mut size, header)
        };
        if read == u32::MAX || read == 0 {
            return;
        }
        self.last_heard = now();
        if raw.header.dwType == RIM_TYPEKEYBOARD.0 {
            let key = unsafe { raw.data.keyboard };
            if key.Message == WM_KEYDOWN || key.Message == WM_SYSKEYDOWN {
                self.on_key(key.VKey);
            }
        } else if raw.header.dwType == RIM_TYPEMOUSE.0 {
            // Movement is judged by the app; here only buttons and the wheel.
            if unsafe { raw.data.mouse.Anonymous.Anonymous.usButtonFlags } != 0 {
                if self.last_heard - self.last_mouse >= QUIET_MS {
                    self.last_mouse = self.last_heard;
                    emit(&Event::Input { kind: "mouse" });
                }
            }
        }
    }

    fn on_key(&mut self, vk: u16) {
        if self.last_heard - self.last_key >= QUIET_MS {
            self.last_key = self.last_heard;
            emit(&Event::Input { kind: "key" });
        }
        let down = |key: VIRTUAL_KEY| unsafe { GetAsyncKeyState(key.0 as i32) } < 0;
        let mods = Mods {
            ctrl: down(VK_CONTROL),
            left_alt: down(VK_LMENU),
            right_alt: down(VK_RMENU),
            win: down(VK_LWIN) || down(VK_RWIN),
        };
        if is_typing(vk, mods) {
            let _ = self.typed.try_send(()); // full: a look is already due
        }
    }

    fn on_poll(&mut self) {
        let fullscreen = foreground_is_fullscreen();
        if self.fullscreen != Some(fullscreen) {
            self.fullscreen = Some(fullscreen);
            emit(&Event::State { fullscreen });
        }
        // Raw Input is silent while an administrator's window is in front, but
        // Windows still notes that somebody is there.
        let Some(last) = last_input() else { return };
        if last == self.last_input {
            return;
        }
        self.last_input = last;
        let explained = self.last_heard.max(OWN_MOVE.load(Ordering::Relaxed)) + EXPLAINED_MS;
        if now() > explained {
            emit(&Event::Input { kind: "other" });
        }
    }
}

/// When the human last did anything, in ticks.
fn last_input() -> Option<u32> {
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe { GetLastInputInfo(&mut info) }.as_bool().then_some(info.dwTime)
}
