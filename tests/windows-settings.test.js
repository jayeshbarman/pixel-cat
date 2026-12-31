import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Settings, SCHEMA} from '../windows/src/settings.js';

const GSCHEMA = fs.readFileSync(new URL(
  '../pixel-cat@jayesh/schemas/org.gnome.shell.extensions.pixel-cat.gschema.xml',
  import.meta.url), 'utf8');

function tempFile(content) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pc-settings-')), 'settings.json');
  if (content !== undefined)
    fs.writeFileSync(file, content);
  return file;
}

test('defaults and ranges are the ones in the GNOME schema', () => {
  const keys = [...GSCHEMA.matchAll(/<key name="([^"]+)"[^>]*>([\s\S]*?)<\/key>/g)];
  assert.deepEqual(keys.map(k => k[1]).sort(), Object.keys(SCHEMA).sort());
  for (const [, name, body] of keys) {
    if (name === 'talk-shortcut')
      continue;                       // Win+K belongs to Windows; see the design
    const raw = body.match(/<default>'?([^<']*)'?<\/default>/)[1];
    assert.equal(String(SCHEMA[name].default), raw, name);
    const range = body.match(/<range min="(\d+)" max="(\d+)"/);
    if (range)
      assert.deepEqual([SCHEMA[name].min, SCHEMA[name].max], [Number(range[1]), Number(range[2])], name);
  }
});

test('a missing file gives the defaults', () => {
  const s = new Settings(tempFile());
  assert.equal(s.get('enabled'), true);
  assert.equal(s.get('mode'), 'chase');
  assert.equal(s.get('play-idle-delay'), 120);
  assert.equal(s.get('talk-shortcut'), 'Control+Alt+K');
});

test('a corrupt file gives the defaults and can still be saved over', () => {
  const file = tempFile('{"mode": "ahe');
  const s = new Settings(file);
  assert.equal(s.get('mode'), 'chase');
  s.set('mode', 'ahead');
  assert.equal(new Settings(file).get('mode'), 'ahead');
});

test('one bad value does not take the good ones down with it', () => {
  const s = new Settings(tempFile(JSON.stringify(
    {mode: 'sideways', size: 9, 'play-idle-delay': '120', speed: 'zoomies', enabled: 'yes'})));
  assert.equal(s.get('mode'), 'chase');
  assert.equal(s.get('size'), 2);
  assert.equal(s.get('play-idle-delay'), 120);
  assert.equal(s.get('enabled'), true);
  assert.equal(s.get('speed'), 'zoomies');
});

test('a JSON file that is not an object gives the defaults', () => {
  for (const content of ['null', '[]', '7'])
    assert.equal(new Settings(tempFile(content)).get('size'), 2);
});

test('changes survive a restart and tell listeners which key changed', () => {
  const file = tempFile();
  const s = new Settings(file);
  const seen = [];
  s.onChange(key => seen.push(key));
  s.set('size', 3);
  s.set('size', 3);                   // no change, no event
  assert.deepEqual(seen, ['size']);
  assert.equal(new Settings(file).get('size'), 3);
});

test('values outside the schema are refused', () => {
  const s = new Settings(tempFile());
  s.set('size', 4);
  s.set('play-idle-delay', 5);
  s.set('mode', 'sideways');
  assert.equal(s.get('size'), 2);
  assert.equal(s.get('play-idle-delay'), 120);
  assert.equal(s.get('mode'), 'chase');
});

test('a folder that cannot be written keeps the change for this session', () => {
  const s = new Settings(path.join(tempFile('x'), 'not-a-folder', 'settings.json'));
  s.set('speed', 'calm');
  assert.equal(s.get('speed'), 'calm');
});

test('a file saved by an editor that marks UTF-8 is read all the same', () => {
  const file = tempFile();
  fs.writeFileSync(file, '\uFEFF{"speed": "calm"}');
  assert.equal(new Settings(file).get('speed'), 'calm');
});
