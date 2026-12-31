// The cat's mind: conversations with Claude Code's engine (the Claude Agent
// SDK), fed through a streaming prompt so the engine and its MCP servers stay
// warm between questions. No SDK or D-Bus imports here: main.js injects
// `query` and the callbacks, so this file runs under plain `node --test`.
//
//   - questions are answered one at a time, in order;
//   - an idle session is closed after IDLE_CLOSE_MS and resumed (by id) if
//     the next question comes within QUIET_RESET_MS; after that, a new chat;
//   - a tool call that isn't on the always-allow list is put to the human
//     (onConfirm) and waits for answer(id, choice). No answer means no.
//   - the engine keeps the conversation history itself, append-only.
import {randomUUID} from 'node:crypto';
import {CHOICES, describeToolCall, isAlwaysAllowed} from './permissions.js';

export const IDLE_CLOSE_MS = 10 * 60 * 1000;
export const QUIET_RESET_MS = 30 * 60 * 1000;
export const CONFIRM_TIMEOUT_MS = 3 * 60 * 1000;
export const MAX_INPUT_CHARS = 2000;

export function stamp(date) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
}

// What the cat says when something goes wrong, by kind.
export function explain(kind, brain = 'claude-code', model = '') {
  const relogin = {
    'claude-code': 'Open Claude Code, sign in again (/login), then ask me again.',
    'api-key': 'Set a new key with: cd agent && npm run brain -- api-key',
    'custom': 'Check the URL and key with: cd agent && npm run brain',
  }[brain];
  switch (kind) {
  case 'no-key':
    return brain === 'custom'
      ? 'I need the key for your custom brain. Run: cd agent && npm run brain -- custom <url> <model>'
      : 'I need an API key first. Run: cd agent && npm run brain -- api-key';
  case 'auth':
    return `My login didn't work. ${relogin}`;
  case 'billing':
    return "There's a billing problem with the account I think with. Please check it.";
  case 'limit':
    return brain === 'claude-code'
      ? "I've hit your plan's usage limit for now. Let's talk again a bit later!"
      : 'Too many questions at once! Give me a minute, then ask again.';
  case 'busy':
    return 'My brain is busy right now. Try again in a little while.';
  case 'model':
    return `My model${model ? ` (${model})` : ''} isn't available here. ` +
      'Pick another with: cd agent && npm run brain -- model <name>';
  case 'muddled':
    return "Mrrp, I got muddled. I've started a fresh chat, so please ask me again.";
  case 'too-long':
    return 'My answer got too long and was cut off. Ask me for a shorter one?';
  case 'steps':
    return 'That took too many steps, so I stopped. Could you split it into smaller jobs?';
  case 'budget':
    return "That's my thinking budget for today. Let's talk again tomorrow!";
  case 'engine':
    return 'My thinking engine stopped. Ask me again? (Details: journalctl --user -u pixel-cat-agent)';
  case 'config':
    return 'My brain settings are incomplete. Check them with: cd agent && npm run brain';
  case 'choose':
    return 'Choose my brain first. In the pixel-cat folder run: cd agent && npm run brain';
  default:
    return 'Something went wrong in my head. Try again?';
  }
}

const ERROR_KINDS = {
  authentication_failed: 'auth',
  oauth_org_not_allowed: 'auth',
  verification_required: 'auth',
  cloud_credential_error: 'auth',
  account_on_hold: 'billing',
  billing_error: 'billing',
  rate_limit: 'limit',
  overloaded: 'busy',
  server_error: 'busy',
  model_not_found: 'model',
  invalid_request: 'muddled',
  max_output_tokens: 'too-long',
};

// null for a good answer, else the kind of problem (see explain()).
export function problemKind(result) {
  if (result.subtype === 'error_max_turns')
    return 'steps';
  if (result.subtype === 'error_max_budget_usd')
    return 'budget';
  if (result.subtype === 'success' && !result.is_error)
    return null;
  if (ERROR_KINDS[result.assistantError])
    return ERROR_KINDS[result.assistantError];
  const status = result.api_error_status;
  if (status === 401 || status === 403)
    return 'auth';
  if (status === 404)
    return 'model';
  if (status === 429)
    return 'limit';
  if (status === 400 || status === 413)
    return 'muddled';
  if (status >= 500)
    return 'busy';
  return 'unknown';
}

// A prompt the engine reads from while we keep adding to it.
export class Inbox {
  constructor() {
    this._items = [];
    this._waiting = [];
    this._done = false;
  }

  push(item) {
    if (this._done)
      return false;
    const next = this._waiting.shift();
    if (next)
      next({value: item, done: false});
    else
      this._items.push(item);
    return true;
  }

  end() {
    this._done = true;
    for (const next of this._waiting.splice(0))
      next({value: undefined, done: true});
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => {
        if (this._items.length)
          return Promise.resolve({value: this._items.shift(), done: false});
        if (this._done)
          return Promise.resolve({value: undefined, done: true});
        return new Promise(resolve => this._waiting.push(resolve));
      },
      return: () => {
        this.end();
        return Promise.resolve({value: undefined, done: true});
      },
    };
  }
}

// One live engine conversation. send() resolves with the turn's `result`.
class Session {
  constructor(query, options, {onInit, log}) {
    this.closed = false;
    this.costSoFar = 0;          // the engine reports cost per session so far
    this.model = options.model ?? '';
    this._cancelled = false;
    this._turn = null;
    this._log = log;
    this._inbox = new Inbox();
    this.query = query({prompt: this._inbox, options});
    this._read(onInit);
  }

  send(text) {
    if (this.closed)
      return Promise.reject(new Error('the session is closed'));
    return new Promise((resolve, reject) => {
      this._turn = {resolve, reject, error: null};
      this._inbox.push({
        type: 'user',
        message: {role: 'user', content: text},
        parent_tool_use_id: null,
      });
    });
  }

  async _read(onInit) {
    try {
      for await (const msg of this.query) {
        if (msg?.type === 'system' && msg.subtype === 'init') {
          if (msg.model)
            this.model = msg.model;
          onInit?.(msg);
        } else if (msg?.type === 'assistant' && msg.error && this._turn) {
          this._turn.error = msg.error;
        } else if (msg?.type === 'result' && this._turn) {
          const turn = this._turn;
          this._turn = null;
          turn.resolve({...msg, assistantError: turn.error});
        }
      }
    } catch (e) {
      if (!this._cancelled)
        this._log?.(`engine error: ${e?.message ?? e}`);
    } finally {
      this.closed = true;
      const turn = this._turn;
      this._turn = null;
      turn?.reject(Object.assign(new Error('the engine stopped'), {cancelled: this._cancelled}));
    }
  }

  close() {
    if (this.closed)
      return;
    this.closed = true;
    this._cancelled = true;
    this._inbox.end();
    try {
      this.query.close?.();
    } catch (e) {
      // Already gone.
    }
  }
}

export class Mind {
  // query:        the SDK's query() (or a stand-in)
  // buildOptions: ({canUseTool, resume}) => options; may throw an Error whose
  //               `kind` is a key of explain() (e.g. 'no-key')
  // brain():      'claude-code' | 'api-key' | 'custom', for wording problems
  // alwaysAllow(): tool rules that never need asking (read live)
  // onEngine(q):  a session started; q is the live engine (accountInfo() etc.)
  constructor({
    query, buildOptions, budget = null, brain = () => 'claude-code',
    alwaysAllow = () => [], onAlways = () => {}, now = () => new Date(),
    timers = {setTimeout, clearTimeout},
    onSay = () => {}, onStatus = () => {}, onConfirm = () => {}, onSettled = () => {},
    onInit = () => {}, onEngine = () => {}, onSpend = () => {}, log = () => {},
    idleCloseMs = IDLE_CLOSE_MS, quietResetMs = QUIET_RESET_MS,
    confirmTimeoutMs = CONFIRM_TIMEOUT_MS,
  }) {
    Object.assign(this, {
      _query: query, _buildOptions: buildOptions, _budget: budget, _brain: brain,
      _alwaysAllow: alwaysAllow, _onAlways: onAlways, _now: now, _timers: timers,
      _onSay: onSay, _onStatus: onStatus, _onConfirm: onConfirm, _onSettled: onSettled,
      _onInit: onInit, _onEngine: onEngine, _onSpend: onSpend, _log: log,
      _idleCloseMs: idleCloseMs,
      _quietResetMs: quietResetMs, _confirmTimeoutMs: confirmTimeoutMs,
    });
    this._session = null;
    this._sessionId = null;
    this._lastAt = null;
    this._idleTimer = null;
    this._confirms = new Map();
    this._pending = 0;
    this._queue = Promise.resolve();
  }

  get status() {
    return this._pending > 0 ? 'thinking' : 'idle';
  }

  // Questions are answered one at a time, in the order they were asked.
  ask(text) {
    const clean = String(text ?? '').trim().slice(0, MAX_INPUT_CHARS);
    if (!clean)
      return Promise.resolve();
    this._pending++;
    if (this._pending === 1)
      this._onStatus(this.status);
    const job = this._queue
      .then(() => this._answer(clean))
      .catch(e => {
        this._log(`unexpected failure: ${e?.stack ?? e}`);
        this._onSay(explain('unknown'), 'problem');
      })
      .finally(() => {
        this._pending--;
        if (this._pending === 0)
          this._onStatus(this.status);
      });
    this._queue = job;
    return job;
  }

  // The human's answer to a question from onConfirm.
  answer(id, choice) {
    const finish = this._confirms.get(id);
    if (!finish)
      return false;
    finish(CHOICES.includes(choice) ? choice : 'deny');
    return true;
  }

  // Forget the current chat; the next question starts a new one.
  reset() {
    this._closeSession();
    this._sessionId = null;
    this._lastAt = null;
  }

  shutdown() {
    for (const finish of [...this._confirms.values()])
      finish('deny');
    this._closeSession();
  }

  _closeSession() {
    this._timers.clearTimeout(this._idleTimer);
    this._idleTimer = null;
    this._session?.close();
    this._session = null;
  }

  _armIdleClose() {
    this._timers.clearTimeout(this._idleTimer);
    this._idleTimer = this._timers.setTimeout(() => this._closeSession(), this._idleCloseMs);
    this._idleTimer?.unref?.();
  }

  async _ensureSession(now) {
    if (this._lastAt === null || now.getTime() - this._lastAt > this._quietResetMs) {
      this._closeSession();
      this._sessionId = null;
    }
    if (this._session && !this._session.closed)
      return this._session;
    const options = await this._buildOptions({
      canUseTool: (name, input, extra) => this._canUseTool(name, input, extra),
      resume: this._sessionId ?? undefined,
    });
    this._session = new Session(this._query, options, {
      onInit: msg => {
        this._sessionId = msg.session_id ?? this._sessionId;
        this._onInit(msg);
      },
      log: this._log,
    });
    try {
      this._onEngine(this._session.query);
    } catch (e) {
      this._log(`engine hook failed: ${e?.message ?? e}`);
    }
    return this._session;
  }

  async _answer(text) {
    const now = this._now();
    this._timers.clearTimeout(this._idleTimer);
    if (this._budget?.exhausted(now)) {
      this._onSay(explain('budget'), 'problem');
      return;
    }
    let session;
    try {
      session = await this._ensureSession(now);
    } catch (e) {
      this._log(`could not start the engine: ${e?.message ?? e}`);
      this._onSay(explain(e?.kind ?? 'engine', this._brain()), 'problem');
      return;
    }
    let result;
    try {
      result = await session.send(`[${stamp(now)}] ${text}`);
    } catch (e) {
      if (e?.cancelled)
        return;                        // the chat was reset meanwhile
      this._log(`the engine stopped: ${e?.message ?? e}`);
      this._closeSession();
      this._onSay(explain('engine', this._brain()), 'problem');
      return;
    }
    this._lastAt = this._now().getTime();
    this._countCost(session, result);
    const kind = problemKind(result);
    if (kind) {
      this._log(`turn failed (${kind}): ${result.subtype} ${result.api_error_status ?? ''} ` +
        `${result.assistantError ?? ''} ${(result.errors ?? []).join('; ')}`.trim());
      if (kind === 'muddled')
        this.reset();
      this._onSay(explain(kind, this._brain(), session.model), 'problem');
    } else {
      this._onSay(String(result.result ?? '').trim() || '*blinks slowly*', 'reply');
    }
    if (this._session)
      this._armIdleClose();
  }

  // The engine reports the session's cost so far; count only what is new.
  _countCost(session, result) {
    if (!this._budget)
      return;
    const total = Number(result.total_cost_usd);
    if (!Number.isFinite(total) || total < 0)
      return;
    const spent = total >= session.costSoFar ? total - session.costSoFar : total;
    session.costSoFar = total;
    if (spent > 0) {
      this._budget.record(spent, this._now());
      this._onSpend();
    }
  }

  async _canUseTool(toolName, input, extra = {}) {
    if (isAlwaysAllowed(toolName, this._alwaysAllow()))
      return {behavior: 'allow', updatedInput: input};
    const choice = await this._confirm(toolName, input, extra.signal);
    if (choice === 'allow' || choice === 'always') {
      if (choice === 'always')
        this._onAlways(toolName);
      return {behavior: 'allow', updatedInput: input};
    }
    return {
      behavior: 'deny',
      message: choice === 'timeout'
        ? "Your human didn't answer in time, so this was not done. Don't retry unless they ask again."
        : 'Your human said no, so this was not done. Accept that; do not try another way.',
    };
  }

  _confirm(toolName, input, signal) {
    const id = randomUUID();
    return new Promise(resolve => {
      let timer = null;
      const onAbort = () => finish('deny');
      const finish = choice => {
        if (!this._confirms.has(id))
          return;
        this._confirms.delete(id);
        this._timers.clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
        this._onSettled(id);
        resolve(choice);
      };
      this._confirms.set(id, finish);
      timer = this._timers.setTimeout(() => finish('timeout'), this._confirmTimeoutMs);
      signal?.addEventListener?.('abort', onAbort, {once: true});
      this._onConfirm(id, describeToolCall(toolName, input));
    });
  }
}
