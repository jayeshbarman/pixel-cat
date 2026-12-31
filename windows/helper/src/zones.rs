//! Finds the places the cat must never sit or drag the pointer to: text
//! fields, documents, terminals. The same limits and the same caution as
//! textZones.js on Linux: a window that can't be inspected is entirely off
//! limits. Runs on its own thread, so a slow app delays nothing but this.

use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::HWND;
use windows::Win32::UI::Accessibility::*;

use crate::caret::automation;
use crate::judge::{is_page, is_text, is_words};
use crate::proto::{Event, Rect};
use crate::win::{class_of, emit, frame_of, open_windows, to_rect};

const MAX_WINDOWS: usize = 6;
const MAX_DEPTH: u32 = 8;
const MAX_NODES: u32 = 400;
const MAX_RECTS: usize = 60;
const MIN_SIDE: i32 = 8;
/// Still looking after this long: treat the window as not inspectable.
const PATIENCE: Duration = Duration::from_millis(1500);

pub fn run(app: u32, wanted: Receiver<()>) {
    let uia = automation().ok();
    while wanted.recv().is_ok() {
        emit(&Event::Zones { rects: scan(app, uia.as_ref()) });
    }
}

fn scan(app: u32, uia: Option<&IUIAutomation>) -> Vec<Rect> {
    let mut rects = Vec::new();
    for hwnd in open_windows(app, MAX_WINDOWS) {
        let Some(frame) = frame_of(hwnd) else { continue };
        match uia.and_then(|uia| scan_window(uia, hwnd)) {
            Some(found) => rects.extend(found),
            None => rects.push(frame), // can't inspect: treat as unsafe
        }
        if rects.len() >= MAX_RECTS {
            break;
        }
    }
    rects.truncate(MAX_RECTS);
    rects
}

struct Walk<'a> {
    walker: &'a IUIAutomationTreeWalker,
    facts: &'a IUIAutomationCacheRequest,
    until: Instant,
    nodes: u32,
    rects: Vec<Rect>,
}

/// The text areas of one window, or None when it couldn't be inspected.
fn scan_window(uia: &IUIAutomation, hwnd: HWND) -> Option<Vec<Rect>> {
    if class_of(hwnd) == "ConsoleWindowClass" {
        return None; // the old console is text from edge to edge
    }
    unsafe {
        // Fetch what we need together with each element, to save round trips.
        let facts = uia.CreateCacheRequest().ok()?;
        for property in [
            UIA_ControlTypePropertyId,
            UIA_ClassNamePropertyId,
            UIA_BoundingRectanglePropertyId,
            UIA_IsOffscreenPropertyId,
            UIA_AutomationIdPropertyId,
            UIA_IsValuePatternAvailablePropertyId,
            UIA_ValueIsReadOnlyPropertyId,
        ] {
            facts.AddProperty(property).ok()?;
        }
        let root = uia.ElementFromHandleBuildCache(hwnd, &facts).ok()?;
        let walker = uia.ControlViewWalker().ok()?;
        let mut walk = Walk {
            walker: &walker,
            facts: &facts,
            until: Instant::now() + PATIENCE,
            nodes: 0,
            rects: Vec::new(),
        };
        walk.visit(&root, 0, false)?;
        // Nothing but the bare window: the app told us nothing at all.
        (!walk.rects.is_empty() || walk.nodes > 1).then_some(walk.rects)
    }
}

impl Walk<'_> {
    /// None when time ran out.
    /// `in_page`: inside a web page, where words count as text too.
    unsafe fn visit(&mut self, node: &IUIAutomationElement, depth: u32, in_page: bool) -> Option<()> {
        if depth > MAX_DEPTH || self.nodes >= MAX_NODES || self.rects.len() >= MAX_RECTS {
            return Some(());
        }
        if Instant::now() > self.until {
            return None;
        }
        unsafe {
            let Ok(kind) = node.CachedControlType() else { return Some(()) };
            if kind == UIA_TitleBarControlTypeId {
                return Some(()); // drawn by Windows; says nothing about the app
            }
            self.nodes += 1;
            let class = node.CachedClassName().map(|c| c.to_string()).unwrap_or_default();
            let page = is_page(kind.0, &name_of(node), read_only(node));
            if !page && (is_text(kind.0, &class) || (in_page && is_words(kind.0))) {
                let hidden = node.CachedIsOffscreen().is_ok_and(|h| h.as_bool());
                if let Ok(r) = node.CachedBoundingRectangle() {
                    let r = to_rect(r);
                    if !hidden && r.width > MIN_SIDE && r.height > MIN_SIDE {
                        self.rects.push(r);
                    }
                }
                return Some(()); // no need to look into the text itself
            }
            let mut child = self.walker.GetFirstChildElementBuildCache(node, self.facts);
            while let Ok(c) = child {
                self.visit(&c, depth + 1, in_page || page)?;
                if self.nodes >= MAX_NODES || self.rects.len() >= MAX_RECTS {
                    break;
                }
                child = self.walker.GetNextSiblingElementBuildCache(&c, self.facts);
            }
        }
        Some(())
    }
}

fn name_of(node: &IUIAutomationElement) -> String {
    unsafe { node.CachedAutomationId() }.map(|id| id.to_string()).unwrap_or_default()
}

/// None when the element doesn't say; Windows would then answer "yes".
fn read_only(node: &IUIAutomationElement) -> Option<bool> {
    let fact = |property| {
        let value = unsafe { node.GetCachedPropertyValue(property) }.ok()?;
        bool::try_from(&value).ok()
    };
    if fact(UIA_IsValuePatternAvailablePropertyId)? {
        fact(UIA_ValueIsReadOnlyPropertyId)
    } else {
        None
    }
}
