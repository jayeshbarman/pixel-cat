// What pixel-cat@jayesh/extension.js does, without GNOME: every 100 ms it
// gathers what the cat can sense, lets the shared core decide, and passes the
// result on. Everything that touches Windows or Electron is handed in, so this
// file runs under plain `node --test`. Keep it in step with extension.js.
import {createCat, tick, summonTo, napNow, TICK_MS} from '../../pixel-cat@jayesh/core/stateMachine.js';
import {stopPlay} from '../../pixel-cat@jayesh/core/play.js';
import {nextAnchor} from '../../pixel-cat@jayesh/core/anchor.js';
import {SHEET} from '../../pixel-cat@jayesh/core/sprites.js';
import {
  createSpeech, say, awaitReply, waiting, stepSpeech, placeBubble,
  addQuestion, settleQuestion, openQuestion,
} from '../../pixel-cat@jayesh/core/speech.js';

const RUNNING = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'alert']);
const SPEEDS = {calm: 0.6, normal: 1.0, zoomies: 1.6};
const WAIT_TICKS = 50;            // dots for up to 5 s while the agent wakes up
const BUSY_MAX_MS = 150 * 1000;   // never look "at work" for longer than this
const ASK_BELOW = 56;             // px: where the cat sits to ask, under the pointer

const halfFor = size => (SHEET.frame * size) / 2;
const contains = (r, p) =>
  p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

export class CatController {
  // screen:       cursor() -> {x, y}; displays() -> [{bounds, workArea, primary}]
  // connectAgent: ({onSay, onConfirm, onSettled, onChange}) -> the agent link
  // fullscreen(): is the foreground window fullscreen?
  // panel:        the talk box: setLastReply, setQuestion, setBrain, setUsage
  constructor({
    settings, screen, actor, bubble, pointer, tracker, zones, awake, panel,
    connectAgent, fullscreen = () => false, now = () => performance.now(),
  }) {
    Object.assign(this, {
      _settings: settings, _screen: screen, _actor: actor, _bubble: bubble,
      _pointer: pointer, _tracker: tracker, _zones: zones, _awake: awake,
      _panel: panel, _connectAgent: connectAgent, _fullscreen: fullscreen, _now: now,
    });
    this._anchor = null;
    this._lastWa = null;
    this._locked = false;
    this._thinkingSince = null;
    this._speech = createSpeech();
    this._agent = null;
  }

  start() {
    const size = this._settings.get('size');
    this._cat = createCat(this._workAreaFor(null), 1, halfFor(size));
    this._actor.setSize(size);
    this._agent = this._connectAgent({
      onSay: (text, kind) => this._onSay(text, kind),
      onConfirm: (id, question) => this._onConfirm(id, question),
      onSettled: id => this._onSettled(id),
      onChange: () => this._onAgentChange(),
    });
    this._settings.onChange(key => {
      if (key === 'size') this._resize();
      if (key === 'enabled') this._applyEnabled();
      if (key === 'avoid-text') this._zones.invalidate();
      this._applyAwake();
    });
    this._applyEnabled();
    this._applyAwake();
  }

  // --- the menu's actions --------------------------------------------------

  comeHere() {
    summonTo(this._cat, this._reachable(this._screen.cursor()));
  }

  takeNap() {
    napNow(this._cat);
  }

  // The human typed something to the cat. The answer comes back via _onSay.
  talk(text) {
    if (!this._settings.get('enabled'))
      return;
    awaitReply(this._speech, WAIT_TICKS);
    this._agent.ask(text, why => this._onSay(why, 'problem'));
  }

  newChat() {
    this._agent.reset();
    this._panel.setLastReply(null);
    this._speak('Fresh start! What shall we talk about?', 'reply');
  }

  answer(id, choice) {
    this._agent.answer(id, choice);
    this._onSettled(id);   // take it down now; the agent's own 'settled' follows
  }

  // GNOME switches extensions off on the lock screen; the cat just freezes.
  setLocked(locked) {
    this._locked = locked;
    if (locked && this._cat.playPhase !== null)
      this._dropPointer();
    this._applyAwake();
  }

  // End the game now; the wait for the next one starts over.
  _dropPointer() {
    stopPlay(this._cat);
    this._cat.awayTicks = 0;
    this._pointer.release();
  }

  // --- settings ------------------------------------------------------------

  _resize() {
    const size = this._settings.get('size');
    this._cat.half = halfFor(size);
    this._actor.setSize(size);
  }

  _applyEnabled() {
    if (this._settings.get('enabled')) {
      this._actor.show();
      return;
    }
    this._actor.hide();
    this._pointer.release();
    this._bubble.hide();
    // A paused cat does nothing: open questions are answered "no".
    for (const q of this._speech.questions)
      this._agent.answer(q.id, 'deny');
    this._speech = createSpeech();
    this._panel.setQuestion(null);
  }

  // "Always" holds the screen whenever the cat is on; "playing" only while the
  // cat actually has hold of the cursor.
  _applyAwake() {
    const setting = this._settings.get('keep-awake');
    const want = this._settings.get('enabled') && !this._locked &&
      (setting === 'always' || (setting === 'playing' && this._cat.playPhase !== null));
    if (want) this._awake.acquire();
    else this._awake.release();
  }

  // --- the agent -----------------------------------------------------------

  _onAgentChange() {
    const agent = this._agent;
    if (!agent)
      return;
    this._panel.setUsage(agent.usage);
    this._panel.setBrain(agent.brain);
    if (agent.status === 'offline' && this._speech.questions.length) {
      this._speech.questions = [];        // its questions left with it
      this._panel.setQuestion(null);
    }
  }

  // The agent wants to use a tool and needs a yes or no. The cat comes over
  // to ask, just below the pointer, and waits.
  _onConfirm(id, question) {
    if (!this._settings.get('enabled')) {
      this._agent.answer(id, 'deny');
      return;
    }
    const first = !openQuestion(this._speech);
    addQuestion(this._speech, id, question);
    this._panel.setQuestion(openQuestion(this._speech));
    if (first) {
      const {x, y} = this._screen.cursor();
      summonTo(this._cat, this._reachable({x, y}, ASK_BELOW));
    }
  }

  _onSettled(id) {
    settleQuestion(this._speech, id);
    this._panel.setQuestion(openQuestion(this._speech));
  }

  _onSay(text, kind) {
    this._panel.setLastReply(text, kind);
    this._speak(text, kind);
  }

  // A paused cat stays quiet; its last words are still in the talk box.
  _speak(text, kind) {
    if (this._settings.get('enabled'))
      say(this._speech, text, kind, TICK_MS);
  }

  _agentThinking() {
    if (this._agent.status !== 'thinking') {
      this._thinkingSince = null;
      return false;
    }
    const now = this._now();
    this._thinkingSince ??= now;
    return now - this._thinkingSince < BUSY_MAX_MS;
  }

  // The bubble follows the cat; it steps aside while the human is typing so
  // it never sits on their text.
  _drawBubble(wa, thinking) {
    const typing = this._cat.typeCooldown > 0 && this._cat.lastInput === 'keyboard';
    const line = stepSpeech(this._speech, {thinking, paused: typing});
    if (!line) {
      this._bubble.hide();
      return;
    }
    const arrived = !(line.kind === 'confirm' && this._cat.wanderTarget);
    this._bubble.show(line.text, line.kind, line.id ?? null, arrived);
    const pos = placeBubble(this._cat, this._bubble.size(), wa);
    this._bubble.setPosition(pos.x, pos.y);
  }

  // --- where the cat may be ------------------------------------------------

  // The work area (desktop minus the taskbar) of the display containing
  // `point`: the cat is never allowed outside it.
  _workAreaFor(point) {
    const displays = this._screen.displays();
    const display = (point && displays.find(d => contains(d.bounds, point))) ??
      displays.find(d => d.primary) ?? displays[0];
    // While displays are being plugged in or out there can be none at all.
    if (!display)
      return this._lastWa ?? {x: 0, y: 0, width: 1024, height: 768};
    const {x, y, width, height} = display.workArea;
    this._lastWa = {x, y, width, height};
    return this._lastWa;
  }

  // The nearest place to `point` (or `below` it) where the cat fits. Here the
  // pointer is often on the taskbar, by the tray icon; the cat would run on
  // the spot for ever trying to get there.
  _reachable(point, below = 0) {
    const wa = this._workAreaFor(point);
    const {half} = this._cat;
    const keep = (v, low, high) => Math.max(low, Math.min(v, high));
    return {
      x: keep(point.x, wa.x + half, wa.x + wa.width - half),
      y: keep(point.y + below, wa.y + half, wa.y + wa.height - half),
    };
  }

  // Which display's work area binds the cat this tick: the typing anchor's
  // while a typing session is alive; that of the place it was called to; the
  // pointer's while chasing it (so the cat can change displays instead of
  // treadmilling at its own edge); otherwise the cat's own.
  _pickWorkArea(pointer, typing, caret) {
    if (typing && caret)
      return this._workAreaFor(caret);
    if (this._anchor && this._cat.typeCooldown > 0)
      return this._workAreaFor(this._anchor);
    if (this._cat.wanderTarget)
      return this._workAreaFor(this._cat.wanderTarget);
    if (RUNNING.has(this._cat.state))
      return this._workAreaFor(pointer);
    return this._workAreaFor(this._cat);
  }

  // May the cat take hold of the real cursor right now?
  _mayPlay() {
    return this._settings.get('play-enabled') && this._pointer.available &&
      !this._fullscreen();
  }

  // --- every 100 ms --------------------------------------------------------

  tick() {
    if (!this._settings.get('enabled') || this._locked)
      return;

    const pointer = this._screen.cursor();
    const human = this._pointer.consumeUserInput(pointer);
    const typing = this._tracker.consumeTyping();
    const caret = this._tracker.caret;
    const wa = this._pickWorkArea(pointer, typing, caret);
    const avoid = this._settings.get('avoid-text') ? this._zones.rects : [];

    this._anchor = nextAnchor(
      this._anchor, typing, caret, this._cat.typeCooldown > 0, wa, this._cat.half);

    const wasPlaying = this._cat.playPhase !== null;
    if (wasPlaying && !this._pointer.available)
      this._dropPointer();             // the helper died: there is nothing to hold
    const thinking = this._agentThinking();
    tick(this._cat, {
      cursor: pointer,
      caret: this._anchor,
      typing,
      screen: wa,
      avoid,
      mode: this._settings.get('mode'),
      speed: SPEEDS[this._settings.get('speed')] ?? 1,
      pointerMoved: human.moved,
      userInput: human.any || typing,
      playAllowed: this._mayPlay(),
      playAfter: Math.round(this._settings.get('play-idle-delay') * 1000 / TICK_MS),
      busy: thinking || waiting(this._speech),
      asking: !!openQuestion(this._speech),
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
    this._drawBubble(wa, thinking);
  }

  destroy() {
    this._agent?.destroy();
    this._agent = null;
    this._pointer.release();
    this._awake.release();
  }
}
