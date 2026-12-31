// The cat's four windows. The cat and its bubble float above everything, never
// take the focus and let clicks through (the bubble catches them only while it
// asks a question). The talk box and the setup window are ordinary ones.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BrowserWindow, ipcMain, screen} from 'electron';
import {SHEET} from '../../pixel-cat@jayesh/core/sprites.js';

const UI = fileURLToPath(new URL('./ui/', import.meta.url));
const ICON = fileURLToPath(new URL('../assets/icon.ico', import.meta.url));
const PAD = 8;               // body.bubble padding in style.css
const TALK_WIDTH = 344;
const TALK_GAP = 8;
const REOPEN_MS = 250;

class Page {
  constructor(file, options) {
    this.win = new BrowserWindow({
      show: false,
      icon: ICON,
      ...options,
      webPreferences: {
        preload: path.join(UI, 'preload.cjs'),
        backgroundThrottling: false,   // the cat's windows never have the focus
      },
    });
    this.win.removeMenu();
    const web = this.win.webContents;
    web.setWindowOpenHandler(() => ({action: 'deny'}));
    web.on('will-navigate', event => event.preventDefault());
    web.on('render-process-gone', () => {
      this._loaded = false;
      web.reload();
    });
    web.on('did-finish-load', () => {
      this._loaded = true;
      for (const [channel, data] of this._last)
        web.send(channel, data);
    });
    this._loaded = false;
    this._last = new Map();
    this.win.loadFile(path.join(UI, file));
  }

  // The latest message on each channel also reaches a page still loading.
  send(channel, data) {
    this._last.set(channel, data);
    if (this._loaded)
      this.win.webContents.send(channel, data);
  }

  listen(channel, fn) {
    ipcMain.on(channel, (event, data) => {
      if (event.sender === this.win.webContents)
        fn(data);
    });
  }
}

class Floating extends Page {
  constructor(file, options) {
    super(file, {
      transparent: true, frame: false, hasShadow: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false,
      skipTaskbar: true, ...options,
    });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setIgnoreMouseEvents(true);
    this._wanted = false;
    this._bounds = null;
  }

  // Always the full bounds: setPosition alone lets windows grow, one rounding
  // at a time, on displays scaled to 125% or 150%.
  _place(bounds) {
    const b = this._bounds;
    if (!b || b.x !== bounds.x || b.y !== bounds.y ||
        b.width !== bounds.width || b.height !== bounds.height) {
      this._bounds = bounds;
      this.win.setBounds(bounds);
    }
    if (this._wanted && !this.win.isVisible())
      this.win.showInactive();
  }

  show() {
    this._wanted = true;        // appears once it has a place to be
  }

  hide() {
    this._wanted = false;
    if (this.win.isVisible())
      this.win.hide();
  }

  // Other always-on-top windows opened later would cover the cat.
  raise() {
    if (this.win.isVisible())
      this.win.moveTop();
  }
}

export class CatWindow extends Floating {
  constructor() {
    super('cat.html', {width: SHEET.frame, height: SHEET.frame});
    this._side = SHEET.frame;
    this._frame = null;
  }

  setSize(scale) {
    this._side = SHEET.frame * scale;
  }

  setFrame(col, row) {
    const frame = `${col},${row}`;
    if (frame === this._frame)
      return;
    this._frame = frame;
    this.send('cat:frame', [col, row]);
  }

  setPosition(x, y) {
    const half = this._side / 2;
    this._place({
      x: Math.round(x - half), y: Math.round(y - half), width: this._side, height: this._side,
    });
  }
}

export class BubbleWindow extends Floating {
  constructor({onChoice}) {
    super('bubble.html', {width: 100, height: 60});
    this._size = null;           // measured by the page
    this._content = null;
    this._asking = false;
    this.listen('bubble:size', size => {
      this._size = size;
    });
    this.listen('bubble:choice', ({id, choice}) => onChoice(id, choice));
  }

  show(text, kind, id = null, ready = true) {
    super.show();
    const content = JSON.stringify([text, kind, id, ready]);
    if (content !== this._content) {
      this._content = content;
      this.send('bubble:show', {text, kind, id, ready});
    }
    this._catchClicks(kind === 'confirm' && ready);
  }

  hide() {
    super.hide();
    this._catchClicks(false);
  }

  _catchClicks(asking) {
    if (asking === this._asking)
      return;
    this._asking = asking;
    this.win.setIgnoreMouseEvents(!asking);
  }

  size() {
    return this._size ?? {width: 0, height: 0};
  }

  setPosition(x, y) {
    if (this._size)
      this._place({
        x: x - PAD, y: y - PAD, width: this._size.width + 2 * PAD, height: this._size.height + 2 * PAD,
      });
  }
}

export class TalkWindow extends Page {
  // anchor(): the tray icon's bounds, or null
  constructor({anchor, onSay, onChoice}) {
    super('talk.html', {
      width: TALK_WIDTH, height: 60, useContentSize: true, frame: false, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, backgroundColor: '#fffdf6',
    });
    this._anchor = anchor;
    this._height = 60;
    this._closedAt = 0;
    this._state = {enabled: true, question: null, reply: null, brain: null, usage: null};
    this.win.on('blur', () => this.close());
    this.win.on('close', event => {     // Alt+F4 puts it away, no more
      event.preventDefault();
      this.close();
    });
    this.listen('talk:height', height => {
      this._height = height;
      this._place();
    });
    this.listen('talk:say', text => {
      this.close();
      onSay(text);
    });
    this.listen('talk:choice', ({id, choice}) => {
      this.close();
      onChoice(id, choice);
    });
    this.listen('talk:close', () => this.close());
    this._update({});
  }

  _update(change) {
    Object.assign(this._state, change);
    this.send('talk:state', this._state);
  }

  // The panel the controller talks to (indicator.js on Linux).
  setEnabled(enabled) { this._update({enabled}); }
  setLastReply(text, kind = 'reply') { this._update({reply: text ? {text, kind} : null}); }
  setQuestion(question) { this._update({question: question ?? null}); }
  setBrain(brain) { this._update({brain}); }
  setUsage(usage) { this._update({usage}); }

  // Next to the tray icon, whichever edge the taskbar is on.
  _place() {
    const at = this._anchor() ?? {...screen.getCursorScreenPoint(), width: 0, height: 0};
    const {workArea: wa} = screen.getDisplayMatching({...at, width: at.width || 1, height: at.height || 1});
    const keep = (v, low, high) => Math.max(low, Math.min(v, high));
    this.win.setBounds({
      x: Math.round(keep(at.x + at.width / 2 - TALK_WIDTH / 2,
        wa.x + TALK_GAP, wa.x + wa.width - TALK_WIDTH - TALK_GAP)),
      y: Math.round(keep(at.y - this._height - TALK_GAP,
        wa.y + TALK_GAP, wa.y + wa.height - this._height - TALK_GAP)),
      width: TALK_WIDTH,
      height: this._height,
    });
  }

  open() {
    this._place();
    this.win.show();
    this.win.focus();
    this.send('talk:focus');
  }

  close() {
    if (!this.win.isVisible())
      return;
    this._closedAt = Date.now();
    this.win.hide();
  }

  // Clicking the tray icon first takes the focus away, which closes the box;
  // that click should not open it right back up.
  toggle() {
    if (this.win.isVisible())
      this.close();
    else if (Date.now() - this._closedAt > REOPEN_MS)
      this.open();
  }
}

let setup = null;

export function openSetup() {
  if (!setup) {
    setup = new Page('setup.html', {
      width: 560, height: 720, minWidth: 420, minHeight: 400, title: "The cat's brain",
      backgroundColor: '#fffdf6',
    });
    setup.win.once('ready-to-show', () => setup?.win.show());
    setup.win.on('closed', () => {
      setup = null;
    });
  } else {
    setup.win.show();
    setup.win.focus();
  }
}

// Answers the setup window's requests, and nobody else's.
export function onSetup(channel, fn) {
  ipcMain.handle(channel, (event, data) => {
    if (event.sender !== setup?.win.webContents)
      throw new Error('not allowed');
    return fn(data);
  });
}
