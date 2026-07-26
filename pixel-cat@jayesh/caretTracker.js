import GLib from 'gi://GLib';
import Atspi from 'gi://Atspi';

export class CaretTracker {
  constructor() {
    this.available = false;
    this._caret = null;
    this._typed = false;
    this._lastInsertMs = 0;
    this._listener = null;
    try {
      Atspi.init();
      this._listener = Atspi.EventListener.new(this._onEvent.bind(this));
      this._listener.register('object:text-changed:insert');
      this._listener.register('object:text-caret-moved');
      this.available = true;
    } catch (e) {
      console.warn(`[pixel-cat] AT-SPI unavailable, typing features off: ${e}`);
    }
  }

  // Edge-triggered: true iff an insert event arrived since the last call.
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
      if (!this._sourceIsFocused(event.source))
        return;
      const now = GLib.get_monotonic_time() / 1000;
      if (event.type.startsWith('object:text-changed:insert')) {
        this._typed = true;
        this._lastInsertMs = now;
      }
      // Only do AT-SPI round-trips during an active typing burst — caret-moved
      // fires on every mouse click in text, and each lookup is a sync D-Bus call.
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

  _updateCaret(source) {
    const win = global.display.focus_window;
    if (!win) {
      this._caret = null;
      return;
    }
    const f = win.get_frame_rect();
    let pos = null;
    try {
      const text = source.get_text_iface();
      if (text) {
        const offset = Math.max(0, text.get_caret_offset());
        let rect = text.get_character_extents(offset, Atspi.CoordType.WINDOW);
        if (rect.width === 0 && rect.height === 0 && offset > 0)
          rect = text.get_character_extents(offset - 1, Atspi.CoordType.WINDOW);
        const inWindow = rect.x >= 0 && rect.y >= 0 &&
          rect.x <= f.width && rect.y <= f.height &&
          !(rect.x === 0 && rect.y === 0);
        if (inWindow)
          pos = {x: f.x + rect.x, y: f.y + rect.y};  // top of the caret's line
      }
    } catch (e) {
      // fall through to the window-center fallback
    }
    this._caret = pos ?? {x: f.x + f.width / 2, y: f.y + f.height / 2};
  }

  destroy() {
    if (this._listener) {
      try {
        this._listener.deregister('object:text-changed:insert');
        this._listener.deregister('object:text-caret-moved');
      } catch (e) {}
      this._listener = null;
    }
    this._caret = null;
  }
}
