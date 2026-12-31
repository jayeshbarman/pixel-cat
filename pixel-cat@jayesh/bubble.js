import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// The cat's speech bubble. What it says, for how long and where it goes is
// decided in core/speech.js; this is only the drawing. Like the cat it lives
// in the top chrome. It is click-through, except while it asks a question
// (kind 'confirm'): then it shows Yes / Always / No buttons.
const KINDS = ['reply', 'problem', 'thinking', 'confirm'];
const CHOICES = [['allow', 'Yes'], ['always', 'Always'], ['deny', 'No']];

export class SpeechBubble {
  // onChoice(questionId, choice): a button was clicked.
  constructor({onChoice} = {}) {
    this._onChoice = onChoice;
    this._label = new St.Label({style_class: 'pixel-cat-bubble-text'});
    const text = this._label.clutter_text;
    text.line_wrap = true;
    text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    text.ellipsize = Pango.EllipsizeMode.NONE;

    this._buttons = new St.BoxLayout({
      style_class: 'pixel-cat-bubble-buttons',
      x_align: Clutter.ActorAlign.END,
      visible: false,
    });
    for (const [choice, label] of CHOICES) {
      const button = new St.Button({
        label,
        style_class: `pixel-cat-bubble-button ${choice}`,
        track_hover: true,
        can_focus: false,
      });
      button.connect('clicked', () => {
        if (this._questionId)
          this._onChoice?.(this._questionId, choice);
      });
      this._buttons.add_child(button);
    }

    const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
    box.add_child(this._label);
    box.add_child(this._buttons);
    this._actor = new St.Bin({
      style_class: 'pixel-cat-bubble',
      child: box,
      reactive: false,
      visible: false,
    });
    Main.layoutManager.addTopChrome(this._actor, {affectsStruts: false});
    this._text = null;
    this._kind = null;
    this._questionId = null;
    this._gone = false;
    this._actor.connect('destroy', () => {
      this._gone = true;
    });
  }

  get alive() {
    return !this._gone && this._actor !== null;
  }

  // questionId: set for kind 'confirm'. ready: false while the cat is still
  // walking over to ask, so nobody has to click a moving button.
  show(text, kind, questionId = null, ready = true) {
    if (!this.alive)
      return;
    if (text !== this._text) {
      this._label.text = text;
      this._text = text;
    }
    if (kind !== this._kind) {
      for (const k of KINDS)
        this._actor.remove_style_class_name(k);
      if (KINDS.includes(kind))
        this._actor.add_style_class_name(kind);
      this._kind = kind;
    }
    const asking = kind === 'confirm' && ready;
    this._questionId = asking ? questionId : null;
    this._buttons.visible = asking;
    this._actor.reactive = asking;   // catch clicks only while asking
    if (!this._actor.visible) {
      this._actor.show();
      // Stay above the cat, which may have been re-created (size change).
      this._actor.get_parent()?.set_child_above_sibling(this._actor, null);
    }
  }

  hide() {
    if (!this.alive || !this._actor.visible)
      return;
    this._actor.hide();
    this._actor.reactive = false;
    this._questionId = null;
  }

  // Natural size at the bubble's max width, so wrapping is accounted for.
  size() {
    if (!this.alive)
      return {width: 0, height: 0};
    const [, width] = this._actor.get_preferred_width(-1);
    const [, height] = this._actor.get_preferred_height(width);
    return {width, height};
  }

  setPosition(x, y) {
    if (this.alive)
      this._actor.set_position(x, y);
  }

  destroy() {
    if (this._actor && !this._gone) {
      Main.layoutManager.removeChrome(this._actor);
      this._actor.destroy();
    }
    this._actor = null;
    this._label = null;
    this._buttons = null;
    this._onChoice = null;
  }
}
