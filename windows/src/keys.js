// The cat's API keys, encrypted for this Windows account (DPAPI, through
// Electron's safeStorage) and kept in keys.json. Another user or another PC
// can't read them. Without encryption nothing is saved at all.
import fs from 'node:fs';
import path from 'node:path';

export const KEY_NAMES = {'api-key': 'anthropic-api-key', 'custom': 'custom-api-key'};

export class KeyStore {
  // crypt: Electron's safeStorage, or a stand-in
  constructor(file, crypt) {
    this._file = file;
    this._crypt = crypt;
  }

  _load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this._file, 'utf8'));
      return saved && typeof saved === 'object' ? saved : {};
    } catch (e) {
      return {};
    }
  }

  _save(saved) {
    fs.mkdirSync(path.dirname(this._file), {recursive: true});
    fs.writeFileSync(this._file, `${JSON.stringify(saved, null, 2)}\n`, {mode: 0o600});
  }

  read(name) {
    try {
      const saved = this._load()[name];
      return saved ? this._crypt.decryptString(Buffer.from(saved, 'base64')) || null : null;
    } catch (e) {
      return null;     // saved by another account or PC: ask for it again
    }
  }

  store(name, value) {
    if (!this._crypt.isEncryptionAvailable())
      throw new Error("This PC can't encrypt the key, so it was not saved.");
    this._save({...this._load(), [name]: this._crypt.encryptString(value).toString('base64')});
  }

  clear(name) {
    const {[name]: gone, ...rest} = this._load();
    if (gone !== undefined)
      this._save(rest);
  }
}

// The key a brain needs: '' when it needs none, null when it is missing.
// On Linux ANTHROPIC_API_KEY wins, because there it comes from the cat's own
// agent.env. On Windows every program sees a developer's own variable, so only
// the key typed into the setup window counts.
export function secretFor(brain, keys) {
  if (brain === 'api-key')
    return keys.read(KEY_NAMES['api-key']);
  if (brain === 'custom')
    return keys.read(KEY_NAMES.custom) ?? '';
  return '';
}
