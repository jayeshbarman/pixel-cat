import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {CatActor} from './cat.js';
import {CaretTracker} from './caretTracker.js';
import {createCat, tick, TICK_MS} from './core/stateMachine.js';
import {nextAnchor} from './core/anchor.js';

const SCALE = 2;
const RUNNING = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'alert']);

export default class PixelCatExtension extends Extension {
  enable() {
    this._anchor = null;
    this._lastWa = null;
    this._cat = createCat(this._workAreaFor(null));
    this._actor = new CatActor(this.path, SCALE);
    this._tracker = new CaretTracker();
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK_MS, () => {
      try {
        this._onTick();
      } catch (e) {
        console.warn(`[pixel-cat] tick failed: ${e}`);
      }
      return GLib.SOURCE_CONTINUE;
    });
  }

  // The work area (desktop minus top bar, dock, and other struts) of the
  // monitor containing `point` — the cat is never allowed outside it.
  _workAreaFor(point) {
    const monitors = Main.layoutManager.monitors;
    let index = Main.layoutManager.primaryIndex;
    if (point) {
      for (const m of monitors) {
        if (point.x >= m.x && point.x < m.x + m.width &&
            point.y >= m.y && point.y < m.y + m.height) {
          index = m.index;
          break;
        }
      }
    }
    // During monitor transitions there can be zero monitors (primaryIndex -1).
    if (index < 0 || monitors.length === 0)
      return this._lastWa ?? {x: 0, y: 0, width: 1024, height: 768};
    const wa = Main.layoutManager.getWorkAreaForMonitor(index);
    this._lastWa = {x: wa.x, y: wa.y, width: wa.width, height: wa.height};
    return this._lastWa;
  }

  // Which monitor's work area binds the cat this tick: the typing anchor's
  // while a typing session is alive; the pointer's while chasing it (so the
  // cat can migrate monitors instead of treadmilling at its own edge);
  // otherwise the cat's own.
  _pickWorkArea(pointer, typing, caret) {
    if (typing && caret)
      return this._workAreaFor({x: caret.x, y: caret.y});
    if (this._anchor && this._cat.typeCooldown > 0)
      return this._workAreaFor(this._anchor);
    if (RUNNING.has(this._cat.state) && !this._cat.wanderTarget)
      return this._workAreaFor(pointer);
    return this._workAreaFor(this._cat);
  }

  _onTick() {
    const [x, y] = global.get_pointer();
    const pointer = {x, y};
    const typing = this._tracker.consumeTyping();
    const caret = this._tracker.caret;
    const wa = this._pickWorkArea(pointer, typing, caret);
    this._anchor = nextAnchor(
      this._anchor, typing, caret, this._cat.typeCooldown > 0, wa);
    tick(this._cat, {
      cursor: pointer,
      caret: this._anchor,
      typing,
      screen: wa,
    });
    this._actor.setFrame(this._cat.frame[0], this._cat.frame[1]);
    this._actor.setPosition(this._cat.x, this._cat.y);
  }

  disable() {
    if (this._timer) {
      GLib.source_remove(this._timer);
      this._timer = null;
    }
    this._tracker?.destroy();
    this._tracker = null;
    this._actor?.destroy();
    this._actor = null;
    this._cat = null;
    this._anchor = null;
    this._lastWa = null;
  }
}
