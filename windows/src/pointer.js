// Moves the real mouse pointer (motion only, never a click) and reports when
// the human takes it back. The judging is core/inputWatch.js, as on Linux.
//
// Two differences from pointerDriver.js. Moves are carried out by another
// process, so a move only counts as done once it is confirmed; until then the
// pointer's position proves nothing. And because the helper hears every key on
// the PC, a key press must not look like mouse movement: typing has to be able
// to win over chasing.
import {InputWatch} from '../../pixel-cat@jayesh/core/inputWatch.js';

export class PointerDriver {
  constructor(link) {
    this._link = link;
    this._watch = new InputWatch();   // where the pointer should be
    this._key = false;
    this._pending = 0;                // moves sent but not confirmed yet
    this._latest = 0;
    link.onInput = kind => {
      if (kind === 'mouse')
        this._watch.noteEvent();
      else
        this._key = true;
    };
  }

  get available() {
    return this._link.available;
  }

  // Since the last call: did the human use the mouse, or anything at all?
  consumeUserInput(pointer) {
    if (!this.available)
      this._pending = 0;
    const waiting = this._pending !== 0;
    const moved = this._watch.consume(pointer);
    const any = moved || this._key;
    this._key = false;
    if (moved && waiting)
      this._pending = 0;              // hands off: ignore the late confirmation
    if (!this._watch.watching && this._pending === 0)
      this._watch.expect(pointer);    // from here on, any drift is the human
    return {moved, any};
  }

  moveTo(x, y) {
    if (!this.available)
      return;
    const id = ++this._latest;
    this._pending = id;
    this._watch.release();
    this._link.move({x, y}, actual => {
      if (this._pending !== id)
        return;                       // a newer move, or the human, came first
      this._pending = 0;
      this._watch.commanded(actual);
    });
  }

  // "Holding it but not moving it this tick": keeps the drift check armed.
  expect(pointer) {
    if (this._pending === 0)
      this._watch.expect(pointer);
  }

  // Stop driving without moving anything: the pointer stays where it is.
  release() {
    this._pending = 0;
    this._watch.release();
  }
}
