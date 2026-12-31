// The link to pixel-cat-helper.exe, which does what only Win32 can: notice
// typing, find the caret and the text areas, move the pointer. One JSON object
// per line in each direction:
//
//   helper -> app  {"t":"ready"}
//                  {"t":"input","kind":"key"|"mouse"|"other"}  the human did something
//                  {"t":"typed","caret":{x,y,height,eob?,win:{x,y,width,height}}}
//                  {"t":"moved","id":1,"x":10,"y":20}
//                  {"t":"state","fullscreen":false}
//                  {"t":"zones","rects":[{x,y,width,height}]}
//   app -> helper  {"cmd":"move","id":1,"x":10,"y":20}   {"cmd":"zones"}
//
// The helper speaks physical pixels, the cat DIPs; this is the only place that
// converts. The helper may be missing, blocked or crash at any moment: the cat
// then simply goes without typing, play and text areas until it is back.
const ZONES_EVERY_MS = 5000;
const ZONES_GIVE_UP_MS = 30000;   // an unanswered scan: ask again after this
const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 60000;
const HEALTHY_MS = 60000;         // ran this long: a crash is news, not a habit

const isRect = r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite);

export class HelperLink {
  // start() -> a child process with piped stdin and stdout
  constructor({
    start, toDip, toPhysical, rectToDip, now = () => performance.now(),
    setTimer = setTimeout, clearTimer = clearTimeout,
  }) {
    Object.assign(this, {
      _startProcess: start, _toDip: toDip, _toPhysical: toPhysical, _rectToDip: rectToDip,
      _now: now, _setTimer: setTimer, _clearTimer: clearTimer,
    });
    this.onInput = null;     // (kind) => {}
    this._child = null;
    this._failures = 0;
    this._timer = null;
    this._closed = false;
    this._moveId = 0;
    this._forget();
    this._start();
  }

  _forget() {
    this.available = false;
    this.fullscreen = false;
    this.caret = null;
    this._typed = false;
    this._rects = [];
    this._askedAt = null;    // when text areas were last asked for
    this._scanning = false;
    this._moves = new Map();
    this._readyAt = null;
  }

  _start() {
    this._timer = null;
    let child;
    try {
      child = this._startProcess();
    } catch (e) {
      this._lost(null, e);
      return;
    }
    this._child = child;
    child.on('error', e => this._lost(child, e));
    child.on('exit', code => this._lost(child, `exit code ${code}`));
    child.stdin.on('error', () => {});   // it died mid-write; 'exit' follows
    child.stdout.setEncoding('utf8');
    let rest = '';
    child.stdout.on('data', chunk => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines)
        this._onLine(child, line);
    });
  }

  _lost(child, why) {
    if (this._closed || child !== this._child || this._timer !== null)
      return;
    this._child = null;
    if (this._readyAt !== null && this._now() - this._readyAt >= HEALTHY_MS)
      this._failures = 0;
    this._forget();
    const delay = Math.min(RETRY_FIRST_MS * 2 ** this._failures++, RETRY_MAX_MS);
    console.warn(`[pixel-cat] helper stopped (${why?.message ?? why}); retrying in ${delay / 1000} s`);
    this._timer = this._setTimer(() => this._start(), delay);
  }

  _onLine(child, line) {
    if (child !== this._child)
      return;
    let m;
    try {
      m = JSON.parse(line);
    } catch (e) {
      return;
    }
    switch (m?.t) {
    case 'ready':
      this.available = true;
      this._readyAt = this._now();
      break;
    case 'input':
      this.onInput?.(m.kind);
      break;
    case 'typed':
      if (isRect({...m.caret, width: 0}) && isRect(m.caret.win)) {
        this.caret = this._caretToDip(m.caret);
        this._typed = true;
      }
      break;
    case 'moved': {
      const done = this._moves.get(m.id);
      this._moves.delete(m.id);
      done?.(this._toDip({x: m.x, y: m.y}));
      break;
    }
    case 'state':
      this.fullscreen = m.fullscreen === true;
      break;
    case 'zones':
      this._scanning = false;
      if (Array.isArray(m.rects))
        this._rects = m.rects.filter(isRect).map(r => this._rectToDip(r));
      break;
    }
  }

  _caretToDip({x, y, height, eob, win}) {
    const r = this._rectToDip({x, y, width: 1, height});
    const {x: wx, y: wy, width, height: wh} = this._rectToDip(win);
    return {x: r.x, y: r.y, height: r.height, eob, win: {x: wx, y: wy, width, height: wh}};
  }

  _send(message) {
    if (this.available)
      this._child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  // Edge-triggered: has the human typed since the last call?
  consumeTyping() {
    const typed = this._typed;
    this._typed = false;
    return typed;
  }

  // The places the cat must not sit or drag the pointer to, refreshed in the
  // background; reading this never waits.
  get rects() {
    if (!this.available)
      return this._rects;
    const age = this._askedAt === null ? Infinity : this._now() - this._askedAt;
    if (age >= (this._scanning ? ZONES_GIVE_UP_MS : ZONES_EVERY_MS)) {
      this._askedAt = this._now();
      this._scanning = true;
      this._send({cmd: 'zones'});
    }
    return this._rects;
  }

  invalidate() {
    this._askedAt = null;
  }

  // done(point) is called with where the pointer really ended up.
  move(point, done) {
    if (!this.available)
      return;
    const id = ++this._moveId;
    this._moves.set(id, done);
    this._send({cmd: 'move', id, ...this._toPhysical(point)});
  }

  destroy() {
    this._closed = true;
    this._clearTimer(this._timer);
    this._child?.stdin.end();
    this._child?.kill();
    this.available = false;
  }
}
