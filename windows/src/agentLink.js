// The cat's link to its thinking part (agent/entry.js), a child process of the
// app. Same shape as pixel-cat@jayesh/agentLink.js: everything is asynchronous
// and the agent may be missing, starting or crashing at any moment; the cat
// itself never waits for it.
const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 60000;
const STOP_WAIT_MS = 2000;       // time to close the engine and its apps
const ACCOUNT_WAIT_MS = 35000;

const NOT_READY = 'Still waking up... try again in a moment.';
const CRASHED = 'My thinking part stopped unexpectedly. Ask me again in a moment?';

export class AgentLink {
  // fork():  starts the process -> {postMessage, on('message' | 'exit'), kill}
  // start(): what to tell it first: {dir, secret, fake}
  constructor({
    fork, start, onSay, onConfirm, onSettled, onChange,
    setTimer = setTimeout, clearTimer = clearTimeout,
  }) {
    Object.assign(this, {
      _fork: fork, _startWith: start, _onSay: onSay, _onConfirm: onConfirm,
      _onSettled: onSettled, _onChange: onChange, _setTimer: setTimer, _clearTimer: clearTimer,
    });
    this._timer = null;
    this._failures = 0;
    this._closed = false;
    this._accountWaiter = null;
    this._start();
  }

  _start() {
    this._timer = null;
    this._state = null;
    let child;
    try {
      child = this._fork();
    } catch (e) {
      console.warn(`[pixel-cat] the agent did not start: ${e.message}`);
      this._retry();
      return;
    }
    this._child = child;
    child.on('message', m => {
      if (child === this._child && !this._closed)
        this._onMessage(m);
    });
    child.on('exit', code => {
      if (child === this._child)
        this._onExit(code);
    });
    child.postMessage({type: 'start', ...this._startWith()});
  }

  _onMessage(m) {
    switch (m?.type) {
    case 'state':
      this._failures = 0;
      this._state = {status: m.status, brain: m.brain, usage: m.usage};
      this._onChange();
      break;
    case 'say':
      this._onSay(m.text, m.kind);
      break;
    case 'confirm':
      this._onConfirm(m.id, m.question);
      break;
    case 'settled':
      this._onSettled(m.id);
      break;
    case 'account':
      this._accountWaiter?.(m);
      break;
    }
  }

  _onExit(code) {
    const wasThinking = this.status === 'thinking';
    this._child = null;
    this._state = null;
    if (this._closed)
      return;
    console.warn(`[pixel-cat] the agent stopped (exit code ${code})`);
    this._accountWaiter?.({error: 'the engine stopped'});
    this._onChange();
    if (wasThinking)
      this._onSay(CRASHED, 'problem');
    this._retry();
  }

  _retry() {
    const delay = Math.min(RETRY_FIRST_MS * 2 ** this._failures++, RETRY_MAX_MS);
    this._timer = this._setTimer(() => this._start(), delay);
  }

  // Settings changed: start over with the new ones.
  restart() {
    this._clearTimer(this._timer);
    this._stopChild();
    this._failures = 0;
    this._start();
    this._onChange();
  }

  _stopChild() {
    const child = this._child;
    this._child = null;            // whatever it still says is ignored
    this._state = null;
    if (!child)
      return;
    child.postMessage({type: 'stop'});
    this._setTimer(() => child.kill(), STOP_WAIT_MS);   // usually long gone by then
  }

  // 'offline' | 'idle' | 'thinking'
  get status() {
    return this._state?.status ?? 'offline';
  }

  get brain() {
    return this._state?.brain ?? null;
  }

  // {spent, limit} in US$, or null when there is no limit.
  get usage() {
    return this._state?.usage ?? null;
  }

  // The answer arrives later through onSay. If the question can't even be
  // delivered, onUndelivered gets the reason to show.
  ask(text, onUndelivered) {
    if (this._child)
      this._child.postMessage({type: 'ask', text});
    else
      onUndelivered(NOT_READY);
  }

  // The human's answer to a question: 'allow' | 'always' | 'deny'.
  answer(id, choice) {
    this._child?.postMessage({type: 'answer', id, choice});
  }

  reset() {
    this._child?.postMessage({type: 'reset'});
  }

  // Which Claude Code account is signed in on this PC, if any.
  findAccount() {
    if (!this._child)
      return Promise.reject(new Error('the engine is not running'));
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => this._accountWaiter?.({error: 'no answer'}), ACCOUNT_WAIT_MS);
      this._accountWaiter = ({account, error}) => {
        clearTimeout(late);
        this._accountWaiter = null;
        if (error)
          reject(new Error(error));
        else
          resolve(account);
      };
      this._child.postMessage({type: 'account'});
    });
  }

  destroy() {
    this._closed = true;
    this._clearTimer(this._timer);
    this._child?.postMessage({type: 'stop'});
  }
}
