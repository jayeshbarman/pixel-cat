import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {CatActor} from './cat.js';
import {CaretTracker} from './caretTracker.js';
import {PointerDriver} from './pointerDriver.js';
import {TextZones} from './textZones.js';
import {AwakeLock} from './awake.js';
import {PixelCatIndicator, addIndicator} from './indicator.js';
import {createCat, tick, summonTo, napNow, TICK_MS} from './core/stateMachine.js';
import {nextAnchor} from './core/anchor.js';
import {ANIMATIONS} from './core/sprites.js';

const UUID = 'pixel-cat@jayesh';
const RUNNING = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'alert']);
const SPEEDS = {calm: 0.6, normal: 1.0, zoomies: 1.6};

export default class PixelCatExtension extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._anchor = null;
    this._lastWa = null;
    this._size = this._settings.get_int('size');

    this._actor = new CatActor(this.path, this._size);
    this._cat = createCat(this._workAreaFor(null), 1, (32 * this._size) / 2);
    this._tracker = new CaretTracker();
    this._pointer = new PointerDriver();
    this._zones = new TextZones();
    this._awake = new AwakeLock();

    const sit = ANIMATIONS.sit.frames[0];
    this._indicator = new PixelCatIndicator(this._settings, {
      sitContent: this._actor.frameContent(sit[0], sit[1]),
      comeHere: () => {
        const [x, y] = global.get_pointer();
        summonTo(this._cat, {x, y});
      },
      takeNap: () => napNow(this._cat),
    });
    addIndicator(UUID, this._indicator);

    this._settingsHandler = this._settings.connect('changed', (s, key) => {
      if (key === 'size') this._rebuildActor();
      if (key === 'enabled') this._applyEnabled();
      if (key === 'avoid-text') this._zones.invalidate();
      this._applyAwake();
    });

    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK_MS, () => {
      try {
        this._onTick();
      } catch (e) {
        console.warn(`[pixel-cat] tick failed: ${e}`);
      }
      return GLib.SOURCE_CONTINUE;
    });
    this._applyEnabled();
    this._applyAwake();
  }

  _rebuildActor() {
    const size = this._settings.get_int('size');
    if (size === this._size)
      return;
    this._size = size;
    const {x, y} = this._cat;
    this._actor?.destroy();
    this._actor = new CatActor(this.path, size);
    this._cat.half = (32 * size) / 2;
    this._cat.x = x;
    this._cat.y = y;
    const sit = ANIMATIONS.sit.frames[0];
    this._indicator?.setFrameContent(this._actor.frameContent(sit[0], sit[1]));
    this._applyEnabled();
  }

  _applyEnabled() {
    const on = this._settings.get_boolean('enabled');
    if (on) {
      this._actor?.show();
    } else {
      this._actor?.hide();
      this._pointer?.release();
    }
  }

  // "Always" holds the lock whenever the cat is on; "playing" only while the
  // cat actually has hold of the cursor.
  _applyAwake() {
    const setting = this._settings.get_string('keep-awake');
    const on = this._settings.get_boolean('enabled');
    const want = on && (setting === 'always' ||
      (setting === 'playing' && this._cat?.playPhase !== null));
    if (want) this._awake.acquire();
    else this._awake.release();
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

  // May the cat take hold of the real cursor right now? Anything that implies
  // the user is present, or that moving the pointer would interfere, says no.
  _mayPlay() {
    if (!this._settings.get_boolean('play-enabled') || !this._pointer.available)
      return false;
    try {
      if (Main.overview.visible || Main.modalCount > 0)
        return false;
      if (Main.sessionMode.isLocked || Main.sessionMode.currentMode !== 'user')
        return false;
      if (global.display.focus_window?.is_fullscreen())
        return false;
    } catch (e) {
      return false;
    }
    return true;
  }

  _onTick() {
    if (!this._settings.get_boolean('enabled'))
      return;

    const [px, py] = global.get_pointer();
    const pointer = {x: px, y: py};
    const userMoved = this._pointer.consumeUserInput(pointer);
    const typing = this._tracker.consumeTyping();
    const caret = this._tracker.caret;
    const wa = this._pickWorkArea(pointer, typing, caret);
    const avoid = this._settings.get_boolean('avoid-text') ? this._zones.rects : [];

    this._anchor = nextAnchor(
      this._anchor, typing, caret, this._cat.typeCooldown > 0, wa, this._cat.half);

    const wasPlaying = this._cat.playPhase !== null;
    tick(this._cat, {
      cursor: pointer,
      caret: this._anchor,
      typing,
      screen: wa,
      avoid,
      mode: this._settings.get_string('mode'),
      speed: SPEEDS[this._settings.get_string('speed')] ?? 1,
      pointerMoved: userMoved,
      userInput: userMoved || typing,
      playAllowed: this._mayPlay(),
      playAfter: Math.round(
        this._settings.get_int('play-idle-delay') * 1000 / TICK_MS),
    });

    const playing = this._cat.playPhase !== null;
    if (this._cat.pointerTarget)
      this._pointer.moveTo(this._cat.pointerTarget.x, this._cat.pointerTarget.y);
    else if (playing)
      this._pointer.expect(pointer);   // stalking or napping: it must not move
    else if (wasPlaying)
      this._pointer.release();

    if (wasPlaying !== playing)
      this._applyAwake();

    this._actor.setFrame(this._cat.frame[0], this._cat.frame[1]);
    this._actor.setPosition(this._cat.x, this._cat.y);
  }

  disable() {
    if (this._timer) {
      GLib.source_remove(this._timer);
      this._timer = null;
    }
    if (this._settingsHandler) {
      this._settings.disconnect(this._settingsHandler);
      this._settingsHandler = null;
    }
    this._indicator?.destroy();
    this._indicator = null;
    this._awake?.destroy();
    this._awake = null;
    this._pointer?.destroy();
    this._pointer = null;
    this._zones?.destroy();
    this._zones = null;
    this._tracker?.destroy();
    this._tracker = null;
    this._actor?.destroy();
    this._actor = null;
    this._cat = null;
    this._anchor = null;
    this._lastWa = null;
    this._settings = null;
  }
}
