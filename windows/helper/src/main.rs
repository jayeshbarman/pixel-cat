//! pixel-cat-helper: Pixel Cat's eyes and paws on Windows.
//!
//! Started by the app (windows/src/helperLink.js) with pipes for stdin and
//! stdout, and gone as soon as the app closes them. Three threads besides the
//! one reading commands, so nothing slow can hold up a pointer move:
//!
//!   input   hears keys and mouse buttons (Raw Input: observes, never delays)
//!   caret   after a typing key, finds the text caret
//!   zones   on request, finds the text areas on screen
//!
//! Which keys are pressed never leaves keys.rs.
#![cfg_attr(windows, windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))]

mod judge;
mod keys;
mod proto;

#[cfg(windows)]
mod caret;
#[cfg(windows)]
mod input;
#[cfg(windows)]
mod win;
#[cfg(windows)]
mod zones;

#[cfg(not(windows))]
fn main() {
    eprintln!("pixel-cat-helper only does something on Windows");
}

#[cfg(windows)]
fn main() {
    use proto::{Command, Event};
    use std::io::BufRead;
    use std::sync::mpsc::sync_channel;
    use std::thread;

    win::use_physical_pixels();
    let app = win::parent_pid_from_args();

    // Room for one waiting request each: more would only be stale.
    let (typed, on_typed) = sync_channel::<()>(1);
    let (scan, on_scan) = sync_channel::<()>(1);
    let (listening, on_listening) = sync_channel::<()>(1);
    thread::spawn(move || caret::run(app, on_typed));
    thread::spawn(move || zones::run(app, on_scan));
    thread::spawn(move || input::run(typed, listening));
    let _ = on_listening.recv();
    win::emit(&Event::Ready);

    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        match serde_json::from_str(&line) {
            Ok(Command::Move { id, x, y }) => {
                input::note_own_move();
                if let Some((x, y)) = win::move_pointer(x, y) {
                    win::emit(&Event::Moved { id, x, y });
                }
            }
            Ok(Command::Zones) => {
                let _ = scan.try_send(());
            }
            Err(_) => {}
        }
    }
    std::process::exit(0); // the app is gone
}
