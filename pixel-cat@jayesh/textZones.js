import GLib from 'gi://GLib';
import Atspi from 'gi://Atspi';

// Finds the places the cat must never sit or drag the cursor: text fields,
// editors, terminals. Walks the accessible tree of on-screen windows with hard
// caps, because this runs on the compositor's thread.
//
// If a window cannot be inspected (some Electron/Java apps report nothing), the
// whole window becomes a no-go area — conservative on purpose.
const CACHE_MS = 5000;
const MAX_DEPTH = 8;
const MAX_NODES = 400;
const MAX_RECTS = 60;

const TEXT_ROLES = new Set([
  Atspi.Role.ENTRY,
  Atspi.Role.TEXT,
  Atspi.Role.PASSWORD_TEXT,
  Atspi.Role.DOCUMENT_TEXT,
  Atspi.Role.DOCUMENT_FRAME,
  Atspi.Role.TERMINAL,
  Atspi.Role.PARAGRAPH,
]);

export class TextZones {
  constructor() {
    this._rects = [];
    this._stamp = 0;
    this._available = false;
    try {
      Atspi.init();
      this._available = true;
    } catch (e) {
      console.warn(`[pixel-cat] AT-SPI unavailable, text zones off: ${e}`);
    }
  }

  // Cached list of rects to avoid, in global coordinates.
  get rects() {
    const now = GLib.get_monotonic_time() / 1000;
    if (now - this._stamp < CACHE_MS)
      return this._rects;
    this._stamp = now;
    this._rects = this._scan();
    return this._rects;
  }

  invalidate() {
    this._stamp = 0;
  }

  _scan() {
    const rects = [];
    let windows = [];
    try {
      windows = global.display.get_tab_list(0, null)   // NORMAL windows
        .filter(w => !w.minimized)
        .slice(0, 6);
    } catch (e) {
      return rects;
    }
    for (const win of windows) {
      let frame;
      try {
        const f = win.get_frame_rect();
        frame = {x: f.x, y: f.y, width: f.width, height: f.height};
      } catch (e) {
        continue;
      }
      if (!this._available) {
        rects.push(frame);                    // can't inspect: treat as unsafe
        continue;
      }
      const found = this._scanWindow(win, frame);
      if (found === null)
        rects.push(frame);                    // inspection failed: same rule
      else
        rects.push(...found);
      if (rects.length >= MAX_RECTS)
        break;
    }
    return rects.slice(0, MAX_RECTS);
  }

  // Returns rects for one window, or null when it could not be inspected.
  _scanWindow(win, frame) {
    let root = null;
    try {
      const pid = win.get_pid();
      const desktop = Atspi.get_desktop(0);
      const count = desktop.get_child_count();
      for (let i = 0; i < count && !root; i++) {
        try {
          const app = desktop.get_child_at_index(i);
          if (app && app.get_process_id() === pid)
            root = app;
        } catch (e) {}
      }
    } catch (e) {
      return null;
    }
    if (!root)
      return null;

    const rects = [];
    let nodes = 0;
    const visit = (node, depth) => {
      if (!node || depth > MAX_DEPTH || nodes >= MAX_NODES || rects.length >= MAX_RECTS)
        return;
      nodes++;
      let role = null;
      try {
        role = node.get_role();
      } catch (e) {
        return;
      }
      if (TEXT_ROLES.has(role)) {
        try {
          const comp = node.get_component_iface();
          const ext = comp?.get_extents(Atspi.CoordType.SCREEN);
          if (ext && ext.width > 8 && ext.height > 8)
            rects.push({x: ext.x, y: ext.y, width: ext.width, height: ext.height});
        } catch (e) {}
        return;                       // no need to descend into the text itself
      }
      let children = 0;
      try {
        children = node.get_child_count();
      } catch (e) {
        return;
      }
      for (let i = 0; i < children && nodes < MAX_NODES; i++) {
        try {
          visit(node.get_child_at_index(i), depth + 1);
        } catch (e) {}
      }
    };
    try {
      visit(root, 0);
    } catch (e) {
      return null;
    }
    // Nothing found in a window that certainly has content: play it safe only
    // when the app told us nothing at all.
    return rects.length > 0 ? rects : (nodes > 1 ? [] : null);
  }

  destroy() {
    this._rects = [];
  }
}
