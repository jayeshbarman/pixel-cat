import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {explain} from '../agent/mind.js';
import {SYSTEM_PROMPT} from '../agent/persona.js';
import {engineEnv, POLICY_NOTE} from '../agent/brain.js';
import {loadConfig, normalize} from '../agent/config.js';
import {windowsWords, WINDOWS_PROMPT} from '../windows/src/agent/words.js';
import {windowsEnv} from '../windows/src/agent/env.js';
import {startAgent} from '../windows/src/agent/entry.js';
import {KeyStore, secretFor} from '../windows/src/keys.js';
import {AgentLink} from '../windows/src/agentLink.js';
import {applySetup, configForSetup, describeApps, forgetTool} from '../windows/src/setup.js';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pc-agent-'));
const LINUX_ONLY = /npm|cd agent|systemctl|journalctl|keyring|gsettings|~\/|top bar/i;

// --- words --------------------------------------------------------------------

test('nothing the cat says on Windows sends you to a Linux command', () => {
  const kinds = ['no-key', 'auth', 'billing', 'limit', 'busy', 'model', 'muddled', 'too-long',
    'steps', 'budget', 'engine', 'config', 'choose', 'unknown'];
  for (const kind of kinds) {
    for (const brain of ['claude-code', 'api-key', 'custom']) {
      const text = windowsWords(explain(kind, brain, 'some-model'));
      assert.doesNotMatch(text, LINUX_ONLY, `${kind}/${brain}`);
      assert.ok(text.length > 20, `${kind}/${brain}: ${text}`);
    }
  }
  assert.doesNotMatch(windowsWords(POLICY_NOTE), LINUX_ONLY);
});

test('problems that need the settings window say where it is', () => {
  for (const [kind, brain] of [['no-key', 'api-key'], ['no-key', 'custom'], ['auth', 'api-key'],
    ['auth', 'custom'], ['model', 'api-key'], ['config', 'custom'], ['choose', '']])
    assert.match(windowsWords(explain(kind, brain, 'm')), /tray icon.*The cat's brain/, `${kind}/${brain}`);
});

test('the persona fits Windows and is otherwise the same cat', () => {
  assert.doesNotMatch(WINDOWS_PROMPT, LINUX_ONLY);
  assert.equal(WINDOWS_PROMPT.length > SYSTEM_PROMPT.length - 40, true);
});

// --- environment ----------------------------------------------------------------

test('odd-case variables cannot steer the engine to another login', () => {
  const env = engineEnv(normalize({brain: 'api-key'}), 'sk-mine', {
    base: windowsEnv({
      anthropic_api_key: 'sk-other', Anthropic_Base_Url: 'https://evil.example',
      Claude_Code_Use_Bedrock: '1', claude_code_oauth_token: 'login', Claude_Config_Dir: 'C:\\x',
      Path: 'C:\\Windows', TEMP: 'C:\\T',
    }),
    isolatedDir: 'C:\\cat',
  });
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-mine');
  assert.equal(env.CLAUDE_CONFIG_DIR, 'C:\\cat');
  assert.equal(env.Path, 'C:\\Windows');
  const text = JSON.stringify(env);
  for (const leaked of ['sk-other', 'evil', 'Bedrock', 'BEDROCK', 'login'])
    assert.ok(!text.includes(leaked), leaked);
});

// --- keys -------------------------------------------------------------------------

const crypt = {   // stands in for Windows' DPAPI
  isEncryptionAvailable: () => true,
  encryptString: s => Buffer.from([...s].reverse().join('') + '!'),
  decryptString: b => {
    const s = b.toString();
    if (!s.endsWith('!'))
      throw new Error('not ours');
    return [...s.slice(0, -1)].reverse().join('');
  },
};

test('keys survive a restart and are never written in plain text', () => {
  const file = path.join(tempDir(), 'keys.json');
  new KeyStore(file, crypt).store('anthropic-api-key', 'sk-secret');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('sk-secret'));
  const keys = new KeyStore(file, crypt);
  assert.equal(keys.read('anthropic-api-key'), 'sk-secret');
  keys.clear('anthropic-api-key');
  assert.equal(new KeyStore(file, crypt).read('anthropic-api-key'), null);
});

test('without encryption a key is refused, not saved in the open', () => {
  const file = path.join(tempDir(), 'keys.json');
  const keys = new KeyStore(file, {...crypt, isEncryptionAvailable: () => false});
  assert.throws(() => keys.store('anthropic-api-key', 'sk-secret'), /encrypt/i);
  assert.equal(fs.existsSync(file), false);
});

test('keys from another PC or a broken file read as no key', () => {
  const file = path.join(tempDir(), 'keys.json');
  fs.writeFileSync(file, JSON.stringify({'anthropic-api-key': Buffer.from('alien').toString('base64')}));
  assert.equal(new KeyStore(file, crypt).read('anthropic-api-key'), null);
  fs.writeFileSync(file, '{oops');
  assert.equal(new KeyStore(file, crypt).read('anthropic-api-key'), null);
});

test('each brain gets only its own key', () => {
  const keys = {read: name => ({'anthropic-api-key': 'A', 'custom-api-key': 'C'})[name]};
  const none = {read: () => null};
  assert.equal(secretFor('api-key', keys), 'A');
  assert.equal(secretFor('custom', keys), 'C');
  assert.equal(secretFor('claude-code', keys), '');
  assert.equal(secretFor('api-key', none), null);
  assert.equal(secretFor('custom', none), '');
});

// --- the agent process ----------------------------------------------------------------

function agentOn(start) {
  const said = [];
  const waiting = [];
  const port = {
    postMessage: m => {
      said.push(m);
      for (const w of [...waiting])
        w();
    },
  };
  const agent = startAgent({port, start: {dir: tempDir(), secret: '', ...start}, log: () => {}});
  const until = test => new Promise((resolve, reject) => {
    const look = () => {
      const hit = said.find(test);
      if (hit) {
        waiting.splice(waiting.indexOf(look), 1);
        clearTimeout(late);
        resolve(hit);
      }
    };
    const late = setTimeout(() => reject(new Error(`never came; got ${JSON.stringify(said)}`)), 5000);
    waiting.push(look);
    look();
  });
  return {said, until, agent};
}

test('in test mode it answers, and asks before using a tool', async () => {
  const {said, until, agent} = agentOn({fake: true});
  const state = await until(m => m.type === 'state');
  assert.deepEqual([state.status, state.brain], ['idle', 'Test mode (no model)']);
  agent.receive({type: 'ask', text: 'use a tool please'});
  await until(m => m.type === 'state' && m.status === 'thinking');
  const {id, question} = await until(m => m.type === 'confirm');
  assert.match(question, /notes/);
  agent.receive({type: 'answer', id, choice: 'allow'});
  await until(m => m.type === 'settled' && m.id === id);
  const reply = await until(m => m.type === 'say');
  assert.deepEqual([reply.kind, reply.text], ['reply', 'Mrrp! (test mode) I saved that to your notes.']);
  assert.equal(said.filter(m => m.type === 'say').length, 1);
  agent.receive({type: 'stop'});
});

test('with no brain chosen it says where to choose one', async () => {
  const {until, agent} = agentOn({});
  assert.equal((await until(m => m.type === 'state')).brain, 'not chosen yet');
  agent.receive({type: 'ask', text: 'hello'});
  const said = await until(m => m.type === 'say');
  assert.equal(said.kind, 'problem');
  assert.match(said.text, /tray icon/);
  agent.receive({type: 'stop'});
});

test('"Always" is remembered in the settings folder', async () => {
  const dir = tempDir();
  const {until, agent} = agentOn({fake: true, dir});
  agent.receive({type: 'ask', text: 'tool'});
  const {id} = await until(m => m.type === 'confirm');
  agent.receive({type: 'answer', id, choice: 'always'});
  await until(m => m.type === 'say');
  assert.ok(loadConfig(dir).alwaysAllow.includes('mcp__notes__save_note'));
  agent.receive({type: 'stop'});
});

// --- the link to it -------------------------------------------------------------------

function linked() {
  const r = {procs: [], said: [], confirms: [], settled: [], changes: 0, timers: []};
  r.link = new AgentLink({
    fork: () => {
      const p = new EventEmitter();
      p.sent = [];
      p.postMessage = m => p.sent.push(m);
      p.kill = () => { p.killed = true; };
      r.procs.push(p);
      return p;
    },
    start: () => ({dir: 'D', secret: 'S', fake: false}),
    setTimer: (fn, ms) => { r.timers.push({fn, ms}); return r.timers.length; },
    clearTimer: () => {},
    onSay: (text, kind) => r.said.push([text, kind]),
    onConfirm: (id, q) => r.confirms.push([id, q]),
    onSettled: id => r.settled.push(id),
    onChange: () => { r.changes++; },
  });
  return r;
}

test('the link starts the agent and passes everything both ways', () => {
  const r = linked();
  const [p] = r.procs;
  assert.deepEqual(p.sent, [{type: 'start', dir: 'D', secret: 'S', fake: false}]);
  assert.equal(r.link.status, 'offline');
  p.emit('message', {type: 'state', status: 'idle', brain: 'B', usage: {spent: 0.1, limit: 2}});
  assert.deepEqual([r.link.status, r.link.brain, r.link.usage], ['idle', 'B', {spent: 0.1, limit: 2}]);
  assert.equal(r.changes, 1);
  r.link.ask('hi', () => assert.fail('it was delivered'));
  r.link.answer('q', 'allow');
  r.link.reset();
  assert.deepEqual(p.sent.slice(1), [
    {type: 'ask', text: 'hi'}, {type: 'answer', id: 'q', choice: 'allow'}, {type: 'reset'}]);
  p.emit('message', {type: 'say', text: 'Mrrp', kind: 'reply'});
  p.emit('message', {type: 'confirm', id: 'q', question: 'Really?'});
  p.emit('message', {type: 'settled', id: 'q'});
  assert.deepEqual([r.said, r.confirms, r.settled], [[['Mrrp', 'reply']], [['q', 'Really?']], ['q']]);
});

test('an agent that crashes mid-thought says so and is started again', () => {
  const r = linked();
  r.procs[0].emit('message', {type: 'state', status: 'thinking', brain: 'B', usage: null});
  r.procs[0].emit('exit', 1);
  assert.equal(r.link.status, 'offline');
  assert.equal(r.link.brain, null);
  assert.equal(r.said.length, 1);
  assert.equal(r.said[0][1], 'problem');
  let why = null;
  r.link.ask('hi', text => { why = text; });
  assert.match(why, /waking up/);
  r.timers[0].fn();
  assert.equal(r.procs.length, 2);
});

test('new settings restart the agent at once, quietly', () => {
  const r = linked();
  const [old] = r.procs;
  old.emit('message', {type: 'state', status: 'thinking', brain: 'B', usage: null});
  r.link.restart();
  assert.deepEqual(old.sent.at(-1), {type: 'stop'});
  assert.equal(old.killed, undefined, 'it gets time to close its engine first');
  assert.equal(r.procs.length, 2);
  old.emit('message', {type: 'say', text: 'late', kind: 'reply'});
  assert.deepEqual([r.said, r.timers.map(t => t.ms)], [[], [2000]]);
  r.timers[0].fn();
  assert.equal(old.killed, true);
  old.emit('exit', 0);
  assert.equal(r.procs.length, 2);
});

test('closing the link stops the agent for good', () => {
  const r = linked();
  r.link.destroy();
  assert.deepEqual(r.procs[0].sent.at(-1), {type: 'stop'});
  r.procs[0].emit('exit', 0);
  assert.equal(r.timers.length, 0);
});

// --- choosing a brain (npm run brain on Linux) ---------------------------------------------

function setupRig({key = null, custom = null, config = {}, accepts = true, account = {email: 'x'}} = {}) {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify(config));
  const stored = {'anthropic-api-key': key, 'custom-api-key': custom};
  const checked = [];
  return {
    dir, stored, checked,
    deps: {
      dir,
      keys: {
        read: n => stored[n], store: (n, v) => { stored[n] = v; }, clear: n => { stored[n] = null; },
      },
      checkKey: async k => {
        checked.push(k);
        if (!accepts)
          throw new Error('invalid x-api-key');
      },
      probe: async () => 'The endpoint answered.',
      findAccount: async () => account,
    },
  };
}
const FORM = {brain: 'api-key', key: '', model: '', effort: 'low', dailyUsd: 2, webTools: true};

test('an API key is checked, then stored, then used', async () => {
  const r = setupRig();
  const out = await applySetup({...FORM, key: ' sk-new '}, r.deps);
  assert.equal(out.ok, true, out.message);
  assert.deepEqual(r.checked, ['sk-new']);
  assert.equal(r.stored['anthropic-api-key'], 'sk-new');
  assert.equal(loadConfig(r.dir).brain, 'api-key');
});

test('a key Anthropic refuses changes nothing', async () => {
  const r = setupRig({key: 'sk-old', accepts: false, config: {brain: 'claude-code'}});
  const out = await applySetup({...FORM, key: 'sk-bad'}, r.deps);
  assert.equal(out.ok, false);
  assert.match(out.message, /invalid x-api-key/);
  assert.equal(r.stored['anthropic-api-key'], 'sk-old');
  assert.equal(loadConfig(r.dir).brain, 'claude-code');
});

test('an empty key box keeps the saved key, but there must be one', async () => {
  assert.equal((await applySetup({...FORM, dailyUsd: 5}, setupRig({key: 'sk-old'}).deps)).ok, true);
  assert.equal((await applySetup(FORM, setupRig().deps)).ok, false);
});

test('a custom brain needs a web address and a model', async () => {
  const good = {...FORM, brain: 'custom', baseUrl: 'https://llm.example/', model: 'm1', authHeader: 'x-api-key', key: 'k'};
  const r = setupRig();
  assert.equal((await applySetup(good, r.deps)).ok, true);
  const saved = loadConfig(r.dir);
  assert.deepEqual([saved.brain, saved.baseUrl, saved.model, saved.authHeader],
    ['custom', 'https://llm.example', 'm1', 'x-api-key']);
  assert.equal((await applySetup({...good, baseUrl: 'llm.example'}, setupRig().deps)).ok, false);
  assert.equal((await applySetup({...good, model: ' '}, setupRig().deps)).ok, false);
});

test('a key is never sent to a custom address that it was not entered for', async () => {
  const r = setupRig({custom: 'k-old', config: {brain: 'custom', baseUrl: 'https://a.example', model: 'm'}});
  const form = {...FORM, brain: 'custom', baseUrl: 'https://b.example', model: 'm', authHeader: 'bearer'};
  await applySetup(form, r.deps);
  assert.equal(r.stored['custom-api-key'], null);
  const same = setupRig({custom: 'k-old', config: {brain: 'custom', baseUrl: 'https://a.example', model: 'm'}});
  await applySetup({...form, baseUrl: 'https://a.example', model: 'm2'}, same.deps);
  assert.equal(same.stored['custom-api-key'], 'k-old');
});

test('the Claude Code brain needs a login', async () => {
  const form = {...FORM, brain: 'claude-code'};
  assert.equal((await applySetup(form, setupRig().deps)).ok, true);
  const none = setupRig({account: {}});
  assert.equal((await applySetup(form, none.deps)).ok, false);
  assert.equal(loadConfig(none.dir).brain, '');
});

test('nonsense in the other fields is refused, and existing choices are kept', async () => {
  const r = setupRig({key: 'k', config: {brain: 'api-key', alwaysAllow: ['WebSearch', 'mcp__a__b']}});
  for (const bad of [{brain: 'psychic'}, {effort: 'heroic'}, {dailyUsd: 0}, {dailyUsd: 'lots'}])
    assert.equal((await applySetup({...FORM, ...bad}, r.deps)).ok, false, JSON.stringify(bad));
  await applySetup({...FORM, webTools: false}, r.deps);
  assert.deepEqual(loadConfig(r.dir).alwaysAllow, ['WebSearch', 'mcp__a__b']);
  forgetTool('mcp__a__b', r.dir);
  assert.deepEqual(loadConfig(r.dir).alwaysAllow, ['WebSearch']);
});

test('the list of apps shows what is wrong and never shows secrets', () => {
  const dir = tempDir();
  assert.deepEqual(describeApps(dir), {apps: [], problem: null});
  fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({mcpServers: {
    notes: {command: 'cmd', args: ['/c', 'npx', 'notes-mcp'], env: {TOKEN: 'hush'}},
    web: {type: 'http', url: 'https://mcp.example', headers: {Authorization: 'Bearer hush'}},
    broken: {type: 'stdio'},
  }}));
  const {apps} = describeApps(dir);
  assert.deepEqual(apps, [
    'notes: cmd /c npx notes-mcp (with TOKEN)',
    'web: https://mcp.example (with Authorization)',
    'broken: ignored, a local server needs a "command"',
  ]);
  fs.writeFileSync(path.join(dir, 'mcp.json'), '{oops');
  assert.match(describeApps(dir).problem, /not valid JSON/);
});

test('a typo in mcp.json is said out loud, and the cat still talks', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'mcp.json'), '{oops');
  const {until, agent} = agentOn({fake: true, dir});
  assert.match((await until(m => m.type === 'say')).text, /mcp\.json is not valid JSON/);
  agent.receive({type: 'ask', text: 'hi'});
  await until(m => m.type === 'say' && m.kind === 'reply');
  agent.receive({type: 'stop'});
});

test('a typo in agent.json: setup still opens, says so, and saving repairs it', async () => {
  const dir = tempDir();
  assert.equal(configForSetup(dir).problem, null);
  fs.writeFileSync(path.join(dir, 'agent.json'), '{"brain": "custom",,}');
  const {config, problem} = configForSetup(dir);
  assert.equal(config.brain, '');
  assert.match(problem, /agent\.json is not valid JSON.*Saving here starts it afresh/);
  const result = await applySetup(
    {brain: 'claude-code', effort: 'low', dailyUsd: '2', webTools: true},
    {dir, keys: {read: () => null}, findAccount: async () => ({email: 'someone'})});
  assert.equal(result.ok, true);
  assert.equal(configForSetup(dir).config.brain, 'claude-code');
  assert.equal(configForSetup(dir).problem, null);
});

test("a developer's own ANTHROPIC_API_KEY never replaces the key given to the cat", () => {
  const before = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'someone-elses';
  try {
    assert.equal(secretFor('api-key', {read: () => 'the-cats'}), 'the-cats');
    assert.equal(secretFor('api-key', {read: () => null}), null);
  } finally {
    if (before === undefined)
      delete process.env.ANTHROPIC_API_KEY;
    else
      process.env.ANTHROPIC_API_KEY = before;
  }
});

test('files saved by an editor that marks UTF-8 are read all the same', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'agent.json'), '\uFEFF{"brain": "claude-code"}');
  fs.writeFileSync(path.join(dir, 'mcp.json'), '\uFEFF{"mcpServers": {"web": {"type": "http", "url": "https://m.example"}}}');
  assert.equal(configForSetup(dir).config.brain, 'claude-code');
  assert.deepEqual(describeApps(dir), {apps: ['web: https://m.example'], problem: null});
  const again = tempDir();
  fs.writeFileSync(path.join(again, 'mcp.json'), '\uFEFF{"mcpServers": {}}');
  const {until, said, agent} = agentOn({fake: true, dir: again});
  await until(m => m.type === 'state');
  assert.ok(!said.some(m => m.type === 'say'), JSON.stringify(said));
  agent.receive({type: 'stop'});
});

test('after closing, the last words of the agent reach nobody', () => {
  // By then the windows they would be shown in are gone.
  const r = linked();
  const heard = [];
  for (const name of ['_onSay', '_onConfirm', '_onSettled', '_onChange'])
    r.link[name] = () => heard.push(name);
  r.link.destroy();
  r.procs[0].emit('message', {type: 'settled', id: 'q1'});
  r.procs[0].emit('message', {type: 'state', status: 'idle', brain: 'b', usage: null});
  r.procs[0].emit('message', {type: 'say', text: 'bye', kind: 'reply'});
  r.procs[0].emit('exit', 0);
  assert.deepEqual(heard, []);
});
