import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {SHEET} from './core/sprites.js';

// The cat's button in the top bar, next to network and battery.
// Its settings are stored in GSettings, so they survive a logout. The talk
// box at the top hands what you type to the agent (via actions.talk).
const DELAYS = [
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes'],
  [600, '10 minutes'],
];
const AWAKE = [
  ['off', 'Off'],
  ['playing', 'While playing'],
  ['always', 'Always'],
];
const SPEEDS = [
  ['calm', 'Calm'],
  ['normal', 'Normal'],
  ['zoomies', 'Zoomies'],
];
const SIZES = [
  [1, 'Small'],
  [2, 'Medium'],
  [3, 'Large'],
];
const TALK_HINT = 'Talk to the cat\u2026';
const OFF_HINT = 'Turn the cat on to talk';
const CHOICES = [
  ['allow', 'Yes, do it'],
  ['always', 'Always allow this'],
  ['deny', 'No'],
];

function wrapping(label) {
  const text = label.clutter_text;
  text.line_wrap = true;
  text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
  text.ellipsize = Pango.EllipsizeMode.NONE;
  return label;
}

// A menu row that only displays something.
function infoRow(styleClass) {
  const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
  const label = wrapping(new St.Label({style_class: styleClass, x_expand: true}));
  item.add_child(label);
  item.visible = false;
  return [item, label];
}

export const PixelCatIndicator = GObject.registerClass(
class PixelCatIndicator extends PanelMenu.Button {
  _init(settings, actions) {
    super._init(0.5, 'Pixel Cat');
    this._settings = settings;
    this._actions = actions;
    this._items = [];
    this._focusSource = 0;
    this._questionId = null;

    // The button's icon is the cat itself, drawn from the sprite sheet.
    this._icon = new St.Widget({
      width: SHEET.frame,
      height: SHEET.frame,
      y_align: Clutter.ActorAlign.CENTER,
    });
    this._icon.set_content_scaling_filters(
      Clutter.ScalingFilter.NEAREST, Clutter.ScalingFilter.NEAREST);
    if (actions.sitContent)
      this._icon.set_content(actions.sitContent);
    this.add_child(this._icon);

    this._build();
    this._settingsHandler = settings.connect('changed', () => this._sync());
    this.menu.connect('open-state-changed', (menu, open) => {
      if (open)
        this._focusTalkSoon();
    });
    this._sync();
  }

  _addSwitch(label, key) {
    const item = new PopupMenu.PopupSwitchMenuItem(label, this._settings.get_boolean(key));
    item.connect('toggled', (o, state) => this._settings.set_boolean(key, state));
    this.menu.addMenuItem(item);
    this._items.push({item, kind: 'switch', key});
    return item;
  }

  // A submenu of mutually exclusive choices, ticked to match the setting.
  _addChoice(label, key, choices, get, set) {
    const sub = new PopupMenu.PopupSubMenuMenuItem(label);
    const entries = [];
    for (const [value, text] of choices) {
      const item = new PopupMenu.PopupMenuItem(text);
      item.connect('activate', () => set(key, value));
      sub.menu.addMenuItem(item);
      entries.push({item, value});
    }
    this.menu.addMenuItem(sub);
    this._items.push({item: sub, kind: 'choice', key, entries, get, label});
    return sub;
  }

  // Talk box, an open question, the cat's last words, its brain and spending.
  _buildTalk() {
    const talk = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
    this._entry = new St.Entry({
      style_class: 'pixel-cat-talk-entry',
      hint_text: TALK_HINT,
      can_focus: true,
      x_expand: true,
    });
    this._entry.clutter_text.connect('activate', () => this._submit());
    talk.add_child(this._entry);
    this.menu.addMenuItem(talk);

    // A question from the cat, answerable from the keyboard too.
    [this._questionItem, this._questionLabel] = infoRow('pixel-cat-last-reply');
    this.menu.addMenuItem(this._questionItem);
    this._choiceItems = CHOICES.map(([choice, label]) => {
      const item = new PopupMenu.PopupMenuItem(label);
      item.connect('activate', () => {
        if (this._questionId)
          this._actions.answer?.(this._questionId, choice);
      });
      item.visible = false;
      this.menu.addMenuItem(item);
      return item;
    });

    [this._replyItem, this._replyLabel] = infoRow('pixel-cat-last-reply');
    this.menu.addMenuItem(this._replyItem);
    [this._brainItem, this._brainLabel] = infoRow('pixel-cat-brain');
    this.menu.addMenuItem(this._brainItem);
    [this._usageItem, this._usageLabel] = infoRow('pixel-cat-usage');
    this.menu.addMenuItem(this._usageItem);

    this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
  }

  _submit() {
    const text = this._entry.get_text().trim();
    if (!text || !this._settings.get_boolean('enabled'))
      return;
    this._entry.set_text('');
    this.menu.close();
    this._actions.talk?.(text);
  }

  // The menu grabs focus when it opens; take it for the talk box right after.
  _focusTalkSoon() {
    if (this._focusSource)
      return;
    this._focusSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._focusSource = 0;
      if (this.menu.isOpen && this._entry.reactive)
        this._entry.grab_key_focus();
      return GLib.SOURCE_REMOVE;
    });
  }

  // Keyboard shortcut: open the menu, ready to type.
  openTalk() {
    if (!this.menu.isOpen)
      this.menu.toggle();
    this._focusTalkSoon();
  }

  setLastReply(text, kind = 'reply') {
    if (!text) {
      this._replyItem.visible = false;
      this._replyLabel.text = '';
      return;
    }
    this._replyLabel.text = kind === 'problem' ? `\u26a0 ${text}` : `Pixel: ${text}`;
    this._replyItem.visible = true;
  }

  // The oldest open question ({id, text}), or null.
  setQuestion(question) {
    this._questionId = question?.id ?? null;
    const open = !!question;
    if (open)
      this._questionLabel.text = `Pixel asks: ${question.text}`;
    this._questionItem.visible = open;
    for (const item of this._choiceItems)
      item.visible = open;
  }

  // What the agent thinks with, or null when it isn't running.
  setBrain(text) {
    this._brainItem.visible = !!text;
    if (text)
      this._brainLabel.text = `Brain: ${text}`;
  }

  // {spent, limit} in US$; hidden unless there is a limit (pay-per-use brain).
  setUsage(usage) {
    if (!usage?.limit) {
      this._usageItem.visible = false;
      return;
    }
    this._usageLabel.text =
      `Thinking budget today: $${usage.spent.toFixed(2)} of $${usage.limit.toFixed(2)}`;
    this._usageItem.visible = true;
  }

  _build() {
    this._buildTalk();

    this._addSwitch('Cat enabled', 'enabled');

    this._addChoice('Behaviour', 'mode', [
      ['chase', 'Chase cursor'],
      ['ahead', 'Stay ahead (shy)'],
    ], k => this._settings.get_string(k), (k, v) => this._settings.set_string(k, v));

    this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    this._addSwitch('Play with cursor when idle', 'play-enabled');
    this._addChoice('Start playing after', 'play-idle-delay', DELAYS,
      k => this._settings.get_int(k), (k, v) => this._settings.set_int(k, v));
    this._addChoice('Keep screen awake', 'keep-awake', AWAKE,
      k => this._settings.get_string(k), (k, v) => this._settings.set_string(k, v));
    this._addSwitch('Avoid text areas', 'avoid-text');

    this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    this._addChoice('Speed', 'speed', SPEEDS,
      k => this._settings.get_string(k), (k, v) => this._settings.set_string(k, v));
    this._addChoice('Size', 'size', SIZES,
      k => this._settings.get_int(k), (k, v) => this._settings.set_int(k, v));

    this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    const come = new PopupMenu.PopupMenuItem('Come here');
    come.connect('activate', () => this._actions.comeHere?.());
    this.menu.addMenuItem(come);

    const nap = new PopupMenu.PopupMenuItem('Take a nap');
    nap.connect('activate', () => this._actions.takeNap?.());
    this.menu.addMenuItem(nap);

    const fresh = new PopupMenu.PopupMenuItem('Start a new chat');
    fresh.connect('activate', () => this._actions.newChat?.());
    this.menu.addMenuItem(fresh);
  }

  // Reflect the current settings in the menu and dim the icon when paused.
  _sync() {
    for (const entry of this._items) {
      if (entry.kind === 'switch') {
        const on = this._settings.get_boolean(entry.key);
        if (entry.item.state !== on)
          entry.item.setToggleState(on);
      } else {
        const current = entry.get(entry.key);
        let label = entry.label;
        for (const {item, value} of entry.entries) {
          const active = value === current;
          item.setOrnament(active
            ? PopupMenu.Ornament.CHECK
            : PopupMenu.Ornament.NO_DOT);
          if (active)
            label = `${entry.label}: ${item.label.text}`;
        }
        entry.item.label.text = label;
      }
    }
    const on = this._settings.get_boolean('enabled');
    this._icon.opacity = on ? 255 : 90;
    this._entry.reactive = on;
    this._entry.can_focus = on;
    this._entry.clutter_text.editable = on;
    this._entry.hint_text = on ? TALK_HINT : OFF_HINT;
  }

  setFrameContent(content) {
    if (content)
      this._icon.set_content(content);
  }

  destroy() {
    if (this._focusSource) {
      GLib.source_remove(this._focusSource);
      this._focusSource = 0;
    }
    if (this._settingsHandler) {
      this._settings.disconnect(this._settingsHandler);
      this._settingsHandler = null;
    }
    this._items = [];
    super.destroy();
  }
});

export function addIndicator(uuid, indicator) {
  Main.panel.addToStatusArea(uuid, indicator, 0, 'right');
}
