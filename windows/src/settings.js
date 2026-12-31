// The cat's settings: the same keys, defaults and ranges as the GNOME schema
// (pixel-cat@jayesh/schemas), kept in a small JSON file. A missing, corrupt or
// hand-edited file can never stop the cat: each bad value falls back alone.
import fs from 'node:fs';
import path from 'node:path';
import {withoutBom} from './bom.js';

export const SCHEMA = {
  'enabled': {type: 'boolean', default: true},
  'mode': {type: 'choice', values: ['chase', 'ahead'], default: 'chase'},
  'play-enabled': {type: 'boolean', default: true},
  'play-idle-delay': {type: 'int', min: 30, max: 3600, default: 120},
  'keep-awake': {type: 'choice', values: ['off', 'playing', 'always'], default: 'playing'},
  'avoid-text': {type: 'boolean', default: true},
  'speed': {type: 'choice', values: ['calm', 'normal', 'zoomies'], default: 'normal'},
  'size': {type: 'int', min: 1, max: 3, default: 2},
  // Super+K on GNOME; Windows keeps Win+K for itself (Cast).
  'talk-shortcut': {type: 'text', default: 'Control+Alt+K'},
};

function valid(key, value) {
  const s = SCHEMA[key];
  switch (s?.type) {
  case 'boolean':
    return typeof value === 'boolean';
  case 'choice':
    return s.values.includes(value);
  case 'int':
    return Number.isInteger(value) && value >= s.min && value <= s.max;
  case 'text':
    return typeof value === 'string';
  default:
    return false;
  }
}

export class Settings {
  constructor(file) {
    this._file = file;
    this._listeners = [];
    this._values = {};
    let saved = null;
    try {
      saved = JSON.parse(withoutBom(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      if (e.code !== 'ENOENT')
        console.warn(`[pixel-cat] settings unreadable, using defaults: ${e.message}`);
    }
    for (const [key, {default: fallback}] of Object.entries(SCHEMA))
      this._values[key] = valid(key, saved?.[key]) ? saved[key] : fallback;
  }

  get(key) {
    return this._values[key];
  }

  set(key, value) {
    if (!valid(key, value) || this._values[key] === value)
      return;
    this._values[key] = value;
    this._save();
    for (const fn of this._listeners)
      fn(key);
  }

  onChange(fn) {
    this._listeners.push(fn);
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this._file), {recursive: true});
      const tmp = `${this._file}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(this._values, null, 2)}\n`);
      fs.renameSync(tmp, this._file);   // never leaves a half-written file behind
    } catch (e) {
      console.warn(`[pixel-cat] settings not saved: ${e.message}`);
    }
  }
}
