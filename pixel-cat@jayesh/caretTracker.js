import GLib from 'gi://GLib';
import Atspi from 'gi://Atspi';

// How we decide "the user is typing": AT-SPI text-changed events from the
// focused app, filtered so programmatic output doesn't count. Human
// keystrokes insert/delete 1-2 chars at human rates; app output (a build
// streaming into a terminal, a log tail) arrives in bigger chunks or
// sustained floods. Both filters below must pass for an event to count.
const CHUNK_MAX = 2;        // chars per event a human keystroke can produce
const FLOOD_RATE = 12;      // accepted events per second beyond human typing
const FLOOD_HOLD_MS = 500;  // how long a detected flood mutes typing

export class CaretTracker {
  constructor() {
    this.available = false;
    this._caret = null;
    this._typed = false;
    this._lastInsertMs = 0;
    this._floodUntil = 0;
    this._recent = [];
    this._listener = null;
    try {
      Atspi.init();
      this._listener = Atspi.EventListener.new(this._onEvent.bind(this));
      this._listener.register('object:text-changed:insert');
      this._listener.register('object:text-changed:delete');
      this._listener.register('object:text-caret-moved');
      this.available = true;
    } catch (e) {
      console.warn(`[pixel-cat] AT-SPI unavailable, typing features off: ${e}`);
    }
  }

  // Edge-triggered: true iff a keystroke-like event arrived since last call.
  consumeTyping() {
    const t = this._typed;
    this._typed = false;
    return t;
  }

  get caret() {
    return this._caret;
  }

  _onEvent(event) {
    try {
      const now = GLib.get_monotonic_time() / 1000;
      const isEdit = event.type.startsWith('object:text-changed:');
      const inBurst = now - this._lastInsertMs < 2000;
      // Ignore stray caret-moved outside a typing burst BEFORE any D-Bus
      // round-trip — caret-moved fires on every mouse click in text.
      if (!isEdit && !inBurst)
        return;
      if (!this._sourceIsFocused(event.source))
        return;
      if (isEdit) {
        const len = Math.abs(event.detail2 || 0) ||
          (typeof event.any_data === 'string' ? event.any_data.length : 1);
        if (len > CHUNK_MAX) {
          this._floodUntil = now + FLOOD_HOLD_MS;   // paste or app output
          return;
        }
        this._recent = this._recent.filter(t => now - t < 1000);
        this._recent.push(now);
        if (this._recent.length > FLOOD_RATE) {
          this._floodUntil = now + FLOOD_HOLD_MS;   // sustained output stream
          return;
        }
        if (now < this._floodUntil)
          return;
        this._typed = true;
        this._lastInsertMs = now;
      }
      if (now - this._lastInsertMs < 2000)
        this._updateCaret(event.source);
    } catch (e) {
      // A misbehaving app must never break the shell.
    }
  }

  // Only the focused app's typing should attract the cat. Sandboxed apps can
  // report unusable pids, so when in doubt we accept the event (spec fallback).
  _sourceIsFocused(source) {
    try {
      const win = global.display.focus_window;
      if (!win)
        return false;
      const pid = source.get_process_id();
      const winPid = win.get_pid();
      if (pid <= 0 || winPid <= 0)
        return true;
      return pid === winPid;
    } catch (e) {
      return true;
    }
  }

  // Reports {x, y, height, eob, win} — x/y is the caret's line-top in global
  // coordinates, height the line height, eob whether the caret sits at the
  // end of the widget's text (blank space ahead), win the window frame.
  // The anchor module (core/anchor.js) turns this into the cat's spot.
  _updateCaret(source) {
    const win = global.display.focus_window;
    if (!win) {
      this._caret = null;
      return;
    }
    const f = win.get_frame_rect();
    const winRect = {x: f.x, y: f.y, width: f.width, height: f.height};
    let pos = null;
    try {
      const text = source.get_text_iface();
      if (text) {
        const offset = Math.max(0, text.get_caret_offset());
        let eob = true;
        try {
          eob = offset >= text.get_character_count() - 1;
        } catch (e) {}
        let rect = text.get_character_extents(offset, Atspi.CoordType.WINDOW);
        if (rect.width === 0 && rect.height === 0 && offset > 0)
          rect = text.get_character_extents(offset - 1, Atspi.CoordType.WINDOW);
        const inWindow = rect.x >= 0 && rect.y >= 0 &&
          rect.x <= f.width && rect.y <= f.height &&
          !(rect.x === 0 && rect.y === 0);
        if (inWindow) {
          pos = {
            x: f.x + rect.x,
            y: f.y + rect.y,
            height: rect.height || 20,
            eob,
            win: winRect,
          };
        }
      }
    } catch (e) {
      // fall through to the window-center fallback
    }
    this._caret = pos ??
      {x: f.x + f.width / 2, y: f.y + f.height / 2, height: 20, eob: true, win: winRect};
  }

  destroy() {
    if (this._listener) {
      try {
        this._listener.deregister('object:text-changed:insert');
      } catch (e) {}
      try {
        this._listener.deregister('object:text-changed:delete');
      } catch (e) {}
      try {
        this._listener.deregister('object:text-caret-moved');
      } catch (e) {}
      this._listener = null;
    }
    this._caret = null;
  }
}
