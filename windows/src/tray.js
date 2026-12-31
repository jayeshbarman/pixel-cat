// The cat's icon by the clock: a click opens the talk box, a right-click the
// menu (menu.js). Dimmed while the cat is switched off, as on Linux.
import {fileURLToPath} from 'node:url';
import {Menu, Tray} from 'electron';
import {menuModel} from './menu.js';

const type = process.platform === 'win32' ? 'ico' : 'png';
const icon = name => fileURLToPath(new URL(`../assets/${name}.${type}`, import.meta.url));

export class CatTray {
  // actions: {talk, come, nap, newChat, setup, quit}; shortcut(): see menu.js
  constructor(settings, actions, {shortcut, onClick}) {
    this._settings = settings;
    this._actions = actions;
    this._shortcut = shortcut;
    this._tray = new Tray(icon('tray'));
    this._tray.setToolTip('Pixel Cat');
    this._tray.on('click', onClick);
    settings.onChange(() => this.refresh());
    this.refresh();
  }

  refresh() {
    const settings = this._settings;
    this._tray.setImage(icon(settings.get('enabled') ? 'tray' : 'tray-off'));
    const items = menuModel(settings, {shortcut: this._shortcut()}).map(item => {
      switch (item.type) {
      case 'switch':
        return {
          type: 'checkbox', label: item.label, checked: item.checked,
          click: () => settings.set(item.key, !settings.get(item.key)),
        };
      case 'choice':
        return {
          label: item.label,
          submenu: item.options.map(o => ({
            type: 'checkbox', label: o.label, checked: o.checked,
            click: () => {
              settings.set(item.key, o.value);
              this.refresh();     // clicking the ticked one again must not untick it
            },
          })),
        };
      case 'action':
        return {
          label: item.label, enabled: item.enabled, accelerator: item.accelerator,
          registerAccelerator: false, click: () => this._actions[item.id](),
        };
      default:
        return {type: 'separator'};
      }
    });
    this._tray.setContextMenu(Menu.buildFromTemplate(items));
  }

  get bounds() {
    const b = this._tray.getBounds();
    return b.width > 0 ? b : null;
  }

  destroy() {
    this._tray.destroy();
  }
}
