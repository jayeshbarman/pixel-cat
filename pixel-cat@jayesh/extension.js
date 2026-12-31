import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {CatActor} from './cat.js';
import {CaretTracker} from './caretTracker.js';
import {PointerDriver} from './pointerDriver.js';
import {TextZones} from './textZones.js';
import {AwakeLock} from './awake.js';
import {AgentLink, UNDELIVERED} from './agentLink.js';
import {SpeechBubble} from './bubble.js';
import {PixelCatIndicator, addIndicator} from './indicator.js';
import {createCat, tick, summonTo, napNow, TICK_MS} from './core/stateMachine.js';
import {nextAnchor} from './core/anchor.js';
import {ANIMATIONS} from './core/sprites.js';
import {
  createSpeech, say, awaitReply, waiting, stepSpeech, placeBubble,
  addQuestion, settleQuestion, openQuestion,
} from './core/speech.js';

const UUID = 'pixel-cat@jayesh';
const RUNNING = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'alert']);
const SPEEDS = {calm: 0.6, normal: 1.0, zoomies: 1.6};
const WAIT_TICKS = 50;                  // dots for up to 5 s while the agent wakes up
const BUSY_MAX_US = 150 * 1000 * 1000;  // never look "at work" for longer than this
const ASK_BELOW = 56;                   // px: where the cat sits to ask, under the pointer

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
    this._speech = createSpeech();
    this._bubble = new SpeechBubble({onChoice: (id, choice) => this._answer(id, choice)});
    this._thinkingSince = null;
    this._agent = new AgentLink({
      onSay: (text, kind) => this._onSay(text, kind),
      onConfirm: (id, question) => this._onConfirm(id, question),
      onSettled: id => this._onSettled(id),
      onChange: () => this._onAgentChange(),
    });

    const sit = ANIMATIONS.sit.frames[0];
    this._indicator = new PixelCatIndicator(this._settings, {
      sitContent: this._actor.frameContent(sit[0], sit[1]),
      comeHere: () => {
        const [x, y] = global.get_pointer();
        summonTo(this._cat, {x, y});
      },
      takeNap: () => napNow(this._cat),
      talk: text => this._talk(text),
      newChat: () => this._newChat(),
      answer: (id, choice) => this._answer(id, choice),
    });
    addIndicator(UUID, this._indicator);

    const bound = Main.wm.addKeybinding('talk-shortcut', this._settings,
      Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
      Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
      () => this._indicator?.openTalk());
    if (bound === Meta.KeyBindingAction.NONE)
      console.warn('[pixel-cat] the talk shortcut is taken by something else');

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
      this._bubble?.hide();
      // A paused cat does nothing: open questions are answered "no".
      for (const q of this._speech?.questions ?? [])
        this._agent?.answer(q.id, 'deny');
      this._speech = createSpeech();
      this._indicator?.setQuestion(null);
    }
  }

  _onAgentChange() {
    const agent = this._agent;
    if (!agent)
      return;
    this._indicator?.setUsage(agent.usage);
    this._indicator?.setBrain(agent.brain);
    if (agent.status === 'offline' && this._speech?.questions.length) {
      this._speech.questions = [];        // its questions left with it
      this._indicator?.setQuestion(null);
    }
  }

  // The agent wants to use a tool and needs a yes or no. The cat comes over
  // to ask, just below the pointer, and waits.
  _onConfirm(id, question) {
    if (!this._settings?.get_boolean('enabled')) {
      this._agent?.answer(id, 'deny');
      return;
    }
    const first = !openQuestion(this._speech);
    addQuestion(this._speech, id, question);
    this._indicator?.setQuestion(openQuestion(this._speech));
    if (first) {
      const [x, y] = global.get_pointer();
      summonTo(this._cat, {x, y: y + ASK_BELOW});
    }
  }

  _onSettled(id) {
    if (!this._speech)
      return;
    settleQuestion(this._speech, id);
    this._indicator?.setQuestion(openQuestion(this._speech));
  }

  _answer(id, choice) {
    this._agent?.answer(id, choice);
    this._onSettled(id);   // take it down now; the agent's Settled follows
  }

  // The human typed something to the cat. The answer comes back via _onSay.
  _talk(text) {
    if (!this._settings.get_boolean('enabled'))
      return;
    awaitReply(this._speech, WAIT_TICKS);
    this._agent?.ask(text, why => this._onSay(UNDELIVERED[why], 'problem'));
  }

  _newChat() {
    this._agent?.reset();
    this._indicator?.setLastReply(null);
    this._speak('Fresh start! What shall we talk about?', 'reply');
  }

  _onSay(text, kind) {
    this._indicator?.setLastReply(text, kind);
    this._speak(text, kind);
  }

  // A paused cat stays quiet; its last words are still in the menu.
  _speak(text, kind) {
    if (this._settings?.get_boolean('enabled'))
      say(this._speech, text, kind, TICK_MS);
  }

  _agentThinking() {
    if (this._agent?.status !== 'thinking') {
      this._thinkingSince = null;
      return false;
    }
    const now = GLib.get_monotonic_time();
    this._thinkingSince ??= now;
    return now - this._thinkingSince < BUSY_MAX_US;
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
    const thinking = this._agentThinking();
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

  disable() {
    if (this._timer) {
      GLib.source_remove(this._timer);
      this._timer = null;
    }
    if (this._settingsHandler) {
      this._settings.disconnect(this._settingsHandler);
      this._settingsHandler = null;
    }
    Main.wm.removeKeybinding('talk-shortcut');
    this._agent?.destroy();
    this._agent = null;
    this._bubble?.destroy();
    this._bubble = null;
    this._speech = null;
    this._thinkingSince = null;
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
