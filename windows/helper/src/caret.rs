//! Finds the text caret after a typing key. Apps differ wildly in what they
//! tell, so it asks in order, cheapest first:
//!
//!   1. the classic Windows caret (Notepad, most older apps)
//!   2. the accessibility caret (Chrome, Edge, Electron apps)
//!   3. UI Automation (Word, Windows Terminal, Store apps)
//!   4. text for sure, but no position: the middle of the window
//!
//! If the focused thing isn't text at all (a game, a button) nothing is
//! reported, and the cat doesn't care about the key.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use windows::core::Interface;
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::Com::*;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::WindowsAndMessaging::*;

use crate::judge::{is_page, is_shown, is_text};
use crate::proto::{Caret, Event, Rect};
use crate::win::{emit, frame_of, process_of};

/// Give the app a moment to put the new character on screen.
const SETTLE: Duration = Duration::from_millis(15);
/// How much text after the caret must be blank to call the rest blank.
const LOOK_AHEAD: i32 = 64;
const DEFAULT_HEIGHT: i32 = 20;

/// UI Automation that never waits long for an app that hangs.
pub fn automation() -> windows::core::Result<IUIAutomation> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let uia: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        if let Ok(uia2) = uia.cast::<IUIAutomation2>() {
            let _ = uia2.SetConnectionTimeout(500);
            let _ = uia2.SetTransactionTimeout(500);
        }
        Ok(uia)
    }
}

pub fn run(app: u32, typed: Receiver<()>) {
    let uia = automation().ok();
    while typed.recv().is_ok() {
        std::thread::sleep(SETTLE);
        if let Some(caret) = find(app, uia.as_ref()) {
            emit(&Event::Typed { caret });
        }
    }
}

struct Spot {
    x: i32,
    y: i32,
    height: i32,
}

impl Spot {
    /// Apps without a caret like to answer "0, 0" or "nowhere".
    fn checked(self, win: &Rect) -> Option<Spot> {
        let real = self.height > 0 && !(self.x == 0 && self.y == 0);
        (real && win.contains(self.x, self.y)).then_some(self)
    }
}

fn find(app: u32, uia: Option<&IUIAutomation>) -> Option<Caret> {
    let front = unsafe { GetForegroundWindow() };
    if front.is_invalid() || process_of(front) == app {
        return None; // typing to the cat itself
    }
    let win = frame_of(front)?;
    let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    unsafe {
        let thread = GetWindowThreadProcessId(front, None);
        let _ = GetGUIThreadInfo(thread, &mut info);
    }
    let focus = if info.hwndFocus.is_invalid() { front } else { info.hwndFocus };

    let text = uia.and_then(focused_text);
    let spot = classic_caret(&info)
        .and_then(|s| s.checked(&win))
        .or_else(|| accessible_caret(focus).and_then(|s| s.checked(&win)))
        .or_else(|| text.as_ref().and_then(caret_in).and_then(|s| s.checked(&win)));
    if spot.is_none() && text.is_none() {
        return None; // not text
    }
    let eob = text.as_ref().and_then(blank_ahead);
    Some(match spot {
        Some(s) => Caret { x: s.x, y: s.y, height: s.height, eob, win },
        None => Caret {
            x: win.x + win.width / 2,
            y: win.y + win.height / 2,
            height: DEFAULT_HEIGHT,
            eob: Some(true),
            win,
        },
    })
}

fn classic_caret(info: &GUITHREADINFO) -> Option<Spot> {
    if info.hwndCaret.is_invalid() {
        return None;
    }
    let r = info.rcCaret;
    let mut p = POINT { x: r.left, y: r.top };
    unsafe { ClientToScreen(info.hwndCaret, &mut p) }.ok().ok()?;
    Some(Spot { x: p.x, y: p.y, height: r.bottom - r.top })
}

fn accessible_caret(focus: HWND) -> Option<Spot> {
    unsafe {
        let mut found = std::ptr::null_mut();
        AccessibleObjectFromWindow(focus, OBJID_CARET.0 as u32, &IAccessible::IID, &mut found).ok()?;
        if found.is_null() {
            return None;
        }
        let caret = IAccessible::from_raw(found);
        let (mut x, mut y, mut width, mut height) = (0, 0, 0, 0);
        let itself = VARIANT::from(0i32); // CHILDID_SELF
        caret.accLocation(&mut x, &mut y, &mut width, &mut height, &itself).ok()?;
        is_shown(width, height).then_some(Spot { x, y, height })
    }
}

/// The focused text, if the focus is somewhere one can type.
struct FocusedText {
    all: IUIAutomationTextRange,
    caret: Option<IUIAutomationTextRange>,
}

fn focused_text(uia: &IUIAutomation) -> Option<FocusedText> {
    unsafe {
        let element = uia.GetFocusedElement().ok()?;
        let kind = element.CurrentControlType().ok()?;
        let read_only = element
            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
            .and_then(|v| v.CurrentIsReadOnly())
            .map(|r| r.as_bool())
            .ok();
        let id = element.CurrentAutomationId().map(|i| i.to_string()).unwrap_or_default();
        if read_only == Some(true) || is_page(kind.0, &id, read_only) {
            return None; // a web page being read, a disabled field
        }
        let text: IUIAutomationTextPattern = element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
        let class = element.CurrentClassName().map(|c| c.to_string()).unwrap_or_default();
        if !is_text(kind.0, &class) {
            return None;
        }
        let caret = element
            .GetCurrentPatternAs::<IUIAutomationTextPattern2>(UIA_TextPattern2Id)
            .and_then(|t| t.GetCaretRange(&mut Default::default()))
            .or_else(|_| text.GetSelection()?.GetElement(0))
            .ok();
        Some(FocusedText { all: text.DocumentRange().ok()?, caret })
    }
}

/// The caret has no width, and many apps give no rectangle for it; then the
/// character after it (its left edge) or before it (its right edge) will do.
fn caret_in(text: &FocusedText) -> Option<Spot> {
    unsafe {
        let caret = text.caret.as_ref()?;
        if let Some((x, y, _, height)) = first_rect(caret) {
            return Some(Spot { x, y, height });
        }
        let after = caret.Clone().ok()?;
        if after.MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, 1).ok()? == 1 {
            if let Some((x, y, _, height)) = first_rect(&after) {
                return Some(Spot { x, y, height });
            }
        }
        let before = caret.Clone().ok()?;
        if before.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1).ok()? != -1 {
            return None;
        }
        let (x, y, width, height) = first_rect(&before)?;
        Some(Spot { x: x + width, y, height })
    }
}

/// The first visible rectangle of a range: x, y, width, height.
fn first_rect(range: &IUIAutomationTextRange) -> Option<(i32, i32, i32, i32)> {
    use windows::Win32::System::Ole::{SafeArrayDestroy, SafeArrayGetElement, SafeArrayGetUBound};
    unsafe {
        let array = range.GetBoundingRectangles().ok()?;
        if array.is_null() {
            return None;
        }
        let mut v = [0f64; 4];
        let whole = SafeArrayGetUBound(array, 1).is_ok_and(|last| last >= 3)
            && (0..4).all(|i| {
                SafeArrayGetElement(array, &(i as i32), &mut v[i] as *mut f64 as *mut _).is_ok()
            });
        let _ = SafeArrayDestroy(array);
        (whole && v[3] > 0.0).then_some((v[0] as i32, v[1] as i32, v[2] as i32, v[3] as i32))
    }
}

/// Is there nothing but blank space after the caret? None if the app won't say.
fn blank_ahead(text: &FocusedText) -> Option<bool> {
    unsafe {
        let rest = text.caret.as_ref()?.Clone().ok()?;
        rest.MoveEndpointByRange(
            TextPatternRangeEndpoint_Start,
            text.caret.as_ref()?,
            TextPatternRangeEndpoint_End,
        )
        .ok()?;
        rest.MoveEndpointByRange(TextPatternRangeEndpoint_End, &text.all, TextPatternRangeEndpoint_End)
            .ok()?;
        let ahead = rest.GetText(LOOK_AHEAD).ok()?.to_string();
        Some(ahead.chars().all(|c| c.is_whitespace() || c == '\0' || c == '\u{FFFC}'))
    }
}
