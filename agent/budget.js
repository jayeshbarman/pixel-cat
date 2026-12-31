// The daily spending cap for the pay-per-use brain (an Anthropic API key).
// The engine reports what each answer cost; the total is kept per local day,
// and once it reaches the limit the cat stops thinking until tomorrow.
import fs from 'node:fs';
import path from 'node:path';

export function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class Budget {
  // store: {load() -> {day, usd} | null, save({day, usd})}
  constructor({limitUsd, store = memoryStore()}) {
    this.limitUsd = limitUsd;
    this._store = store;
    this._state = store.load() ?? {day: null, usd: 0};
  }

  spentToday(now) {
    return this._state.day === dayKey(now) ? this._state.usd : 0;
  }

  exhausted(now) {
    return this.spentToday(now) >= this.limitUsd;
  }

  record(usd, now) {
    const today = dayKey(now);
    const before = this._state.day === today ? this._state.usd : 0;
    this._state = {day: today, usd: before + Math.max(0, usd)};
    try {
      this._store.save(this._state);
    } catch (e) {
      // Keep counting in memory; the cap still holds until a restart.
    }
    return this._state.usd;
  }
}

export function memoryStore(initial = null) {
  let state = initial;
  return {load: () => state, save: s => { state = {...s}; }};
}

// $XDG_STATE_HOME/pixel-cat/usage.json (default ~/.local/state/...).
export function fileStore(file) {
  return {
    load() {
      try {
        const s = JSON.parse(fs.readFileSync(file, 'utf8'));
        return typeof s.day === 'string' && Number.isFinite(s.usd) ? s : null;
      } catch (e) {
        return null;
      }
    },
    save(state) {
      fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
      fs.writeFileSync(file, JSON.stringify(state), {mode: 0o600});
    },
  };
}
