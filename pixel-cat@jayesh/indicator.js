import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {SHEET} from './core/sprites.js';

// The cat's button in the top bar, next to network and battery.
// Everything it offers is stored in GSettings, so it survives a logout.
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

export const PixelCatIndicator = GObject.registerClass(
class PixelCatIndicator extends PanelMenu.Button {
  _init(settings, actions) {
    super._init(0.5, 'Pixel Cat');
    this._settings = settings;
    this._actions = actions;
    this._items = [];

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

  _build() {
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
    this._icon.opacity = this._settings.get_boolean('enabled') ? 255 : 90;
  }

  setFrameContent(content) {
    if (content)
      this._icon.set_content(content);
  }

  destroy() {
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
