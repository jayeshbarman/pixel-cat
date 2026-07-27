// Telling the human's hand apart from the cat's own paw.
//
// When the cat drags the cursor it generates motion that looks exactly like a
// real mouse (measured on GNOME 50: virtual-device events carry no synthetic
// flag). The only reliable signal is expectation: we always know where the
// pointer should be, because we either put it there or deliberately left it
// alone. Anywhere else means a hand. Keys and buttons are unambiguous — the
// cat never synthesises those.
//
// Pure logic so it can be tested without a compositor, and reused by any port.
export const DRIFT_TOLERANCE = 3;   // px of slop before we call it human

export class InputWatch {
  constructor(tolerance = DRIFT_TOLERANCE) {
    this.tolerance = tolerance;
    this._expected = null;
    this._event = false;
  }

  // A key press, button, scroll or touch arrived: unambiguously the user.
  noteEvent() {
    this._event = true;
  }

  // We just moved the pointer here.
  commanded(point) {
    this._expected = {x: Math.round(point.x), y: Math.round(point.y)};
  }

  // We are holding the cursor but not moving it this tick (the cat is
  // stalking it or napping beside it) — it must stay exactly where it is.
  expect(point) {
    this._expected = {x: Math.round(point.x), y: Math.round(point.y)};
  }

  // We are not touching the cursor at all; stop watching it.
  release() {
    this._expected = null;
  }

  get watching() {
    return this._expected !== null;
  }

  // Edge-triggered: did the human do something since the last call?
  consume(pointer) {
    let human = this._event;
    this._event = false;
    if (this._expected) {
      const drift = Math.hypot(pointer.x - this._expected.x,
        pointer.y - this._expected.y);
      if (drift > this.tolerance)
        human = true;
    }
    if (human)
      this._expected = null;   // hands off until we take hold again
    return human;
  }
}
