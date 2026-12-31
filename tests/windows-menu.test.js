import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {menuModel} from '../windows/src/menu.js';
import {SCHEMA} from '../windows/src/settings.js';

const INDICATOR = fs.readFileSync(
  new URL('../pixel-cat@jayesh/indicator.js', import.meta.url), 'utf8');

const settings = (over = {}) => ({get: key => (key in over ? over[key] : SCHEMA[key].default)});
const byKey = (items, key) => items.find(i => i.key === key);
const action = (items, id) => items.find(i => i.id === id);

test('every setting in the GNOME menu is here with the same wording, and nothing else', () => {
  const items = menuModel(settings());
  const code = INDICATOR.replace(/^\s*\/\/.*$/gm, '');      // comments have apostrophes too
  const inLinux = new Set([...code.matchAll(/'((?:[^'\\\n]|\\.)+)'/g)].map(m => m[1]));
  for (const item of items.filter(i => i.key)) {
    assert.ok(inLinux.has(item.title), `"${item.title}" is not in indicator.js`);
    for (const o of item.options ?? [])
      assert.ok(inLinux.has(o.label), `"${o.label}" is not in indicator.js`);
  }
  assert.deepEqual(items.filter(i => i.key).map(i => i.key), [
    'enabled', 'mode', 'play-enabled', 'play-idle-delay', 'keep-awake',
    'avoid-text', 'speed', 'size']);
  assert.deepEqual(items.filter(i => i.id).map(i => i.id),
    ['talk', 'come', 'nap', 'newChat', 'setup', 'quit']);
});

test('choices show the current value and tick it', () => {
  const mode = byKey(menuModel(settings({mode: 'ahead'})), 'mode');
  assert.equal(mode.label, 'Behaviour: Stay ahead (shy)');
  assert.deepEqual(mode.options.map(o => o.checked), [false, true]);
});

test('a play delay that is not in the list ticks nothing', () => {
  const delay = byKey(menuModel(settings({'play-idle-delay': 45})), 'play-idle-delay');
  assert.equal(delay.label, 'Start playing after');
  assert.ok(delay.options.every(o => !o.checked));
});

test('switches follow their setting', () => {
  const items = menuModel(settings({enabled: false}));
  assert.equal(byKey(items, 'enabled').checked, false);
  assert.equal(byKey(items, 'avoid-text').checked, true);
});

test('talking needs the cat on', () => {
  const on = action(menuModel(settings()), 'talk');
  assert.equal(on.label, 'Talk to the cat\u2026');
  assert.equal(on.enabled, true);
  const off = action(menuModel(settings({enabled: false})), 'talk');
  assert.equal(off.label, 'Turn the cat on to talk');
  assert.equal(off.enabled, false);
});

test('the shortcut is only shown when it really works', () => {
  assert.equal(action(menuModel(settings(), {shortcut: 'Control+Alt+K'}), 'talk').accelerator, 'Control+Alt+K');
  assert.equal(action(menuModel(settings(), {shortcut: null}), 'talk').accelerator, undefined);
});
