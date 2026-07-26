import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {CatActor} from './cat.js';
import {CaretTracker} from './caretTracker.js';
import {createCat, tick, TICK_MS} from './core/stateMachine.js';
import {chooseTypingAnchor} from './core/anchor.js';

const SCALE = 2;

export default class PixelCatExtension extends Extension {
  enable() {
    this._anchor = null;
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
  // monitor the cat is on — the cat is never allowed outside it.
  _workAreaFor(cat) {
    let index = Main.layoutManager.primaryIndex;
    if (cat) {
      for (const m of Main.layoutManager.monitors) {
        if (cat.x >= m.x && cat.x < m.x + m.width &&
            cat.y >= m.y && cat.y < m.y + m.height) {
          index = m.index;
          break;
        }
      }
    }
    const wa = Main.layoutManager.getWorkAreaForMonitor(index);
    return {x: wa.x, y: wa.y, width: wa.width, height: wa.height};
  }

  _onTick() {
    const [x, y] = global.get_pointer();
    const wa = this._workAreaFor(this._cat);
    const typing = this._tracker.consumeTyping();
    const caret = this._tracker.caret;
    if (typing && caret)
      this._anchor = chooseTypingAnchor(this._anchor, caret, wa);
    else if (this._cat.typeCooldown === 0)
      this._anchor = null;             // typing session over; forget the spot
    tick(this._cat, {
      cursor: {x, y},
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
  }
}
