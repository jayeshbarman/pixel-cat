import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Holds a session inhibitor so the screen does not blank and the machine does
// not suspend. Belt and braces alongside the cat's cursor play, which already
// resets the idle timer.
//
// org.gnome.SessionManager.Inhibit(app_id, toplevel_xid, reason, flags) -> cookie
const FLAG_SUSPEND = 1 << 2;
const FLAG_IDLE = 1 << 3;

export class AwakeLock {
  constructor(reason = 'Pixel Cat is playing') {
    this._reason = reason;
    this._cookie = null;
    this._pending = false;
  }

  get held() {
    return this._cookie !== null || this._pending;
  }

  acquire() {
    if (this.held)
      return;
    this._pending = true;
    try {
      Gio.DBus.session.call(
        'org.gnome.SessionManager', '/org/gnome/SessionManager',
        'org.gnome.SessionManager', 'Inhibit',
        new GLib.Variant('(susu)',
          ['pixel-cat@jayesh', 0, this._reason, FLAG_IDLE | FLAG_SUSPEND]),
        new GLib.VariantType('(u)'),
        Gio.DBusCallFlags.NONE, -1, null,
        (bus, res) => {
          this._pending = false;
          try {
            this._cookie = bus.call_finish(res).deepUnpack()[0];
          } catch (e) {
            console.warn(`[pixel-cat] could not keep the screen awake: ${e}`);
            this._cookie = null;
          }
        });
    } catch (e) {
      this._pending = false;
      console.warn(`[pixel-cat] inhibit call failed: ${e}`);
    }
  }

  release() {
    const cookie = this._cookie;
    this._cookie = null;
    if (cookie === null)
      return;
    try {
      Gio.DBus.session.call(
        'org.gnome.SessionManager', '/org/gnome/SessionManager',
        'org.gnome.SessionManager', 'Uninhibit',
        new GLib.Variant('(u)', [cookie]), null,
        Gio.DBusCallFlags.NONE, -1, null, null);
    } catch (e) {
      console.warn(`[pixel-cat] could not release the awake lock: ${e}`);
    }
  }

  destroy() {
    this.release();
  }
}
