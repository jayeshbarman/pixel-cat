// Pixel Cat for Windows. This file only connects the parts: the shared core
// decides (through controller.js), the helper senses typing and moves the
// pointer, the windows draw, and the agent process thinks.
//
// Settings and logs: %APPDATA%\Pixel Cat (agent.log: the thinking part;
// cat.log: everything else). For development and tests:
//   PIXEL_CAT_DATA=folder       use another settings folder
//   PIXEL_CAT_HELPER=program    a stand-in helper (not in the packaged app)
//   PIXEL_CAT_FAKE_MIND=1       answer without any model
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  app, globalShortcut, powerMonitor, powerSaveBlocker, safeStorage, screen, utilityProcess,
} from 'electron';
import {TICK_MS} from '../../pixel-cat@jayesh/core/stateMachine.js';
import {EFFORTS} from '../../agent/config.js';
import {POLICY_NOTE} from '../../agent/brain.js';
import {CatController} from './controller.js';
import {Settings} from './settings.js';
import {HelperLink} from './helperLink.js';
import {PointerDriver} from './pointer.js';
import {AgentLink} from './agentLink.js';
import {KeyStore, KEY_NAMES, secretFor} from './keys.js';
import {
  applySetup, checkAnthropicKey, configForSetup, describeApps, forgetTool, probeCustom,
} from './setup.js';
import {BubbleWindow, CatWindow, TalkWindow, onSetup, openSetup} from './windows.js';
import {CatTray} from './tray.js';
import {windowsWords} from './agent/words.js';

const WINDOWS = process.platform === 'win32';
const RAISE_EVERY = 20;      // ticks: stay above windows opened later
const here = file => fileURLToPath(new URL(file, import.meta.url));

if (process.env.PIXEL_CAT_DATA)
  app.setPath('userData', process.env.PIXEL_CAT_DATA);
// A few small sprites need no graphics card, and software drawing avoids the
// drivers that turn transparent windows black.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

if (app.requestSingleInstanceLock())
  app.whenReady().then(run);
else
  app.quit();

// The packaged app has no console: keep what went wrong in cat.log.
function keepLog(file) {
  const log = fs.createWriteStream(file, {flags: 'w'});
  log.on('error', () => {});
  const warn = console.warn.bind(console);
  console.warn = (...words) => {
    warn(...words);
    log.write(`${new Date().toISOString()} ${words.join(' ')}\n`);
  };
  log.write(`Pixel Cat ${app.getVersion()}, Windows ${process.getSystemVersion()}\n`);
}

function startHelper() {
  const program = (!app.isPackaged && process.env.PIXEL_CAT_HELPER) || here('../bin/pixel-cat-helper.exe');
  const helper = spawn(program, ['--parent', String(process.pid)],
    {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
  helper.stderr.on('data', text => console.warn(`[pixel-cat] helper: ${String(text).trim()}`));
  return helper;
}

// Elsewhere than on Windows (development) pixels and DIPs are the same thing.
const convert = WINDOWS
  ? {
    toDip: p => screen.screenToDipPoint(p),
    toPhysical: p => screen.dipToScreenPoint({x: Math.round(p.x), y: Math.round(p.y)}),
    rectToDip: r => screen.screenToDipRect(null, r),
  }
  : {toDip: p => p, toPhysical: p => ({x: Math.round(p.x), y: Math.round(p.y)}), rectToDip: r => r};

function displays() {
  const main = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays()
    .map(d => ({bounds: d.bounds, workArea: d.workArea, primary: d.id === main}));
}

class AwakeLock {
  acquire() {
    this._id ??= powerSaveBlocker.start('prevent-display-sleep');
  }

  release() {
    if (this._id !== undefined)
      powerSaveBlocker.stop(this._id);
    this._id = undefined;
  }
}

function run() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, {recursive: true});
  keepLog(path.join(dir, 'cat.log'));
  const settings = new Settings(path.join(dir, 'settings.json'));
  const keys = new KeyStore(path.join(dir, 'keys.json'), safeStorage);
  const log = fs.createWriteStream(path.join(dir, 'agent.log'), {flags: 'w'});
  log.on('error', () => {});

  let tray = null;
  const link = new HelperLink({start: startHelper, ...convert});
  const actor = new CatWindow();
  const bubble = new BubbleWindow({onChoice: (id, choice) => controller.answer(id, choice)});
  const talk = new TalkWindow({
    anchor: () => tray?.bounds ?? null,
    onSay: text => controller.talk(text),
    onChoice: (id, choice) => controller.answer(id, choice),
  });

  let agent = null;
  const connectAgent = handlers => {
    agent = new AgentLink({
      ...handlers,
      fork: () => {
        const child = utilityProcess.fork(here('./agent/entry.js'), [],
          {serviceName: "Pixel Cat's mind", stdio: ['ignore', 'pipe', 'pipe']});
        child.stdout.pipe(log, {end: false});
        child.stderr.pipe(log, {end: false});
        return child;
      },
      start: () => ({
        dir,
        secret: secretFor(configForSetup(dir).config.brain, keys),
        fake: process.env.PIXEL_CAT_FAKE_MIND === '1',
      }),
    });
    return agent;
  };

  const controller = new CatController({
    settings, actor, bubble, connectAgent,
    screen: {cursor: () => screen.getCursorScreenPoint(), displays},
    pointer: new PointerDriver(link),
    tracker: link,
    zones: link,
    awake: new AwakeLock(),
    panel: talk,
    fullscreen: () => link.fullscreen,
  });
  controller.start();

  const shortcut = settings.get('talk-shortcut');
  let gotShortcut = false;
  try {
    gotShortcut = globalShortcut.register(shortcut, () => talk.toggle());
  } catch (e) {
    // Not a shortcut Electron understands: a typo in settings.json.
  }
  if (!gotShortcut)
    console.warn(`[pixel-cat] the talk shortcut ${shortcut} is taken by something else`);

  tray = new CatTray(settings, {
    talk: () => talk.open(),
    come: () => controller.comeHere(),
    nap: () => controller.takeNap(),
    newChat: () => controller.newChat(),
    setup: openSetup,
    quit: () => app.quit(),
  }, {shortcut: () => (gotShortcut ? shortcut : null), onClick: () => talk.toggle()});

  talk.setEnabled(settings.get('enabled'));
  settings.onChange(key => {
    if (key === 'enabled')
      talk.setEnabled(settings.get('enabled'));
  });
  setUpBrain({dir, keys, agent: () => agent});

  let ticks = 0;
  let lastTrouble = null;
  const timer = setInterval(() => {
    try {
      controller.tick();
      if (++ticks % RAISE_EVERY === 0) {
        actor.raise();
        bubble.raise();
      }
    } catch (e) {
      if (e?.message !== lastTrouble)       // once, not ten times a second
        console.warn(`[pixel-cat] tick failed: ${e?.stack ?? e}`);
      lastTrouble = e?.message;
    }
  }, TICK_MS);

  powerMonitor.on('lock-screen', () => controller.setLocked(true));
  powerMonitor.on('unlock-screen', () => controller.setLocked(false));
  app.on('second-instance', () => talk.open());
  app.on('window-all-closed', () => {});    // the tray icon keeps the cat alive
  app.once('will-quit', () => {
    clearInterval(timer);
    globalShortcut.unregisterAll();
    controller.destroy();
    link.destroy();
    tray.destroy();
  });
  app.once('before-quit', () => talk.win.removeAllListeners('close'));
}

// The setup window's requests; what they do is in setup.js.
function setUpBrain({dir, keys, agent}) {
  const state = () => ({
    ...configForSetup(dir),
    saved: {
      'api-key': !!keys.read(KEY_NAMES['api-key']),
      'custom': !!keys.read(KEY_NAMES.custom),
    },
    efforts: EFFORTS,
    note: windowsWords(POLICY_NOTE),
    apps: describeApps(dir),
  });
  const restarted = () => {
    agent().restart();
    return state();
  };

  onSetup('setup:load', state);
  onSetup('setup:save', async form => {
    const result = await applySetup(form, {
      dir, keys, checkKey: checkAnthropicKey, probe: probeCustom,
      findAccount: () => agent().findAccount(),
    });
    return {result, state: result.ok ? restarted() : null};
  });
  onSetup('setup:forget', tool => {
    forgetTool(tool, dir);
    return restarted();
  });
  onSetup('setup:clear-keys', () => {
    for (const name of Object.values(KEY_NAMES))
      keys.clear(name);
    return restarted();
  });
  onSetup('setup:reload', restarted);
  onSetup('setup:open-apps', () => {
    const file = path.join(dir, 'mcp.json');
    if (!fs.existsSync(file))
      fs.writeFileSync(file, '{\n  "mcpServers": {}\n}\n');
    spawn(WINDOWS ? 'notepad.exe' : 'xdg-open', [file], {detached: true, stdio: 'ignore'})
      .on('error', () => {}).unref();
  });
}
