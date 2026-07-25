import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {CatActor} from './cat.js';
import {CaretTracker} from './caretTracker.js';
import {createCat, tick, TICK_MS} from './core/stateMachine.js';

export default class PixelCatExtension extends Extension {
  enable() {
    this._cat = createCat(global.stage.width, global.stage.height);
    this._actor = new CatActor(this.path, 2);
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

  _onTick() {
    const [x, y] = global.get_pointer();
    tick(this._cat, {
      cursor: {x, y},
      caret: this._tracker.caret,
      typing: this._tracker.consumeTyping(),
      screen: {width: global.stage.width, height: global.stage.height},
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
  }
}
