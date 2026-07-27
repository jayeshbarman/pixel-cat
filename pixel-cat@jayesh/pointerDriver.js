import Clutter from 'gi://Clutter';
import {InputWatch} from './core/inputWatch.js';

// Moves the real mouse pointer — motion only, never a click — and reports when
// the human takes it back.
//
// The decision logic lives in core/inputWatch.js (pure, unit-tested); this
// class is only the GNOME plumbing: a virtual pointer device and an observer
// on the stage's event stream.
export class PointerDriver {
  constructor() {
    this._device = null;
    this._watch = new InputWatch();
    this._stageHandler = null;
    try {
      const seat = Clutter.get_default_backend().get_default_seat();
      this._device = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    } catch (e) {
      console.warn(`[pixel-cat] no virtual pointer, cursor play off: ${e}`);
    }
    try {
      this._stageHandler = global.stage.connect('captured-event',
        (actor, event) => this._onEvent(event));
    } catch (e) {
      console.warn(`[pixel-cat] cannot watch input events: ${e}`);
    }
  }

  get available() {
    return this._device !== null;
  }

  _onEvent(event) {
    try {
      switch (event.type()) {
        case Clutter.EventType.KEY_PRESS:
        case Clutter.EventType.BUTTON_PRESS:
        case Clutter.EventType.SCROLL:
        case Clutter.EventType.TOUCH_BEGIN:
        case Clutter.EventType.TOUCHPAD_SWIPE:
        case Clutter.EventType.TOUCHPAD_PINCH:
          this._watch.noteEvent();   // never something the cat produced
          break;
      }
    } catch (e) {
      // Never let event inspection break the shell's input path.
    }
    return Clutter.EVENT_PROPAGATE;   // we only observe; we never consume
  }

  // Edge-triggered: did the human do something since the last call?
  consumeUserInput(pointer) {
    return this._watch.consume(pointer);
  }

  moveTo(x, y) {
    if (!this._device)
      return;
    const ix = Math.round(x);
    const iy = Math.round(y);
    try {
      this._device.notify_absolute_motion(global.get_current_time(), ix, iy);
      this._watch.commanded({x: ix, y: iy});
    } catch (e) {
      console.warn(`[pixel-cat] pointer move failed: ${e}`);
      this._watch.release();
    }
  }

  // "Holding it but not moving it this tick" — keeps the drift check armed.
  expect(pointer) {
    this._watch.expect(pointer);
  }

  // Stop driving without moving anything: the cursor stays where it is.
  release() {
    this._watch.release();
  }

  destroy() {
    if (this._stageHandler) {
      try {
        global.stage.disconnect(this._stageHandler);
      } catch (e) {}
      this._stageHandler = null;
    }
    this._device = null;
    this._watch.release();
  }
}
