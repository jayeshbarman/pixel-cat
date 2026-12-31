// The cat's thinking part on Windows: what agent/main.js is on Linux, but as a
// child process of the app that talks through messages instead of D-Bus. The
// thinking itself is the shared code in agent/.
//
//   app -> agent  start {dir, secret, fake}   ask {text}   answer {id, choice}
//                 reset   account   stop
//   agent -> app  state {status, brain, usage}   say {text, kind}
//                 confirm {id, question}   settled {id}   account {account, error}
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Mind} from '../../../agent/mind.js';
import {Budget, fileStore} from '../../../agent/budget.js';
import {normalize, loadConfig, saveConfig, loadMcp, problemWith} from '../../../agent/config.js';
import {engineOptions, describeBrain} from '../../../agent/brain.js';
import {fakeQuery} from '../../../agent/fakeEngine.js';
import {cleanAgentFiles} from '../bom.js';
import {windowsWords, WINDOWS_PROMPT} from './words.js';
import {windowsEnv} from './env.js';

const withKind = (message, kind) => Object.assign(new Error(message), {kind});

// The engine (and its large program) is only loaded when it is needed.
const loadQuery = async () => (await import('@anthropic-ai/claude-agent-sdk')).query;

function ownFolder(dir, name) {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder, {recursive: true});
  return folder;
}

// At each local midnight "spent today" drops to zero; tell the app.
function atEveryMidnight(fn) {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => {
    fn();
    atEveryMidnight(fn);
  }, next - now).unref();
}

// Ask the engine which Claude Code account it sees. Free: no model is used.
async function claudeCodeAccount() {
  const query = await loadQuery();
  let release;
  const idle = {
    async *[Symbol.asyncIterator]() {
      await new Promise(resolve => {
        release = resolve;
      });
    },
  };
  const env = windowsEnv();
  for (const name of Object.keys(env)) {
    if (name.startsWith('ANTHROPIC_'))
      delete env[name];
  }
  const engine = query({
    prompt: idle,
    options: {
      cwd: os.tmpdir(), env, tools: [], settingSources: [], strictMcpConfig: true,
      persistSession: false, permissionMode: 'default',
    },
  });
  try {
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('the engine did not answer')), 30000).unref());
    return await Promise.race([engine.accountInfo(), timeout]);
  } finally {
    release?.();
    engine.close();
  }
}

// port: {postMessage}; start: {dir, secret, fake}. secret is null when the
// chosen brain needs a key and there is none.
export function startAgent({port, start, log = console.log, onStop = () => {}}) {
  const {dir, secret, fake = false} = start;
  const send = (type, fields) => port.postMessage({type, ...fields});

  cleanAgentFiles(dir);
  let config = normalize();
  let servers = {};
  let trouble = null;
  try {
    config = loadConfig(dir);
    const mcp = loadMcp(dir);
    servers = mcp.servers;
    for (const why of mcp.skipped)
      log(`mcp.json: skipped ${why}`);
  } catch (e) {
    trouble = e.message;             // a hand-edited file with a typo in it
    log(`settings problem: ${trouble}`);
  }
  const configProblem = problemWith(config);

  // Only the pay-per-use brain has a money cap; a plan has its own limits.
  const budget = config.brain === 'api-key' && !fake
    ? new Budget({limitUsd: config.dailyUsd, store: fileStore(path.join(dir, 'usage.json'))})
    : null;
  const workspace = ownFolder(dir, 'workspace');   // the engine's working folder: empty
  const isolatedDir = ownFolder(dir, 'engine');    // engine config without your Claude login

  const info = {};
  let query = fake ? fakeQuery : null;
  const tellState = () => send('state', {
    status: mind.status,
    brain: fake ? 'Test mode (no model)' : describeBrain(config, info),
    usage: budget ? {spent: budget.spentToday(new Date()), limit: budget.limitUsd} : null,
  });

  const mind = new Mind({
    query: options => query(options),
    buildOptions: async ({canUseTool, resume}) => {
      if (configProblem && !fake)    // test mode needs no brain
        throw withKind(configProblem, config.brain ? 'config' : 'choose');
      if (secret === null && !fake)
        throw withKind('no key saved', 'no-key');
      query ??= await loadQuery();
      return engineOptions({
        config, mcpServers: servers, secret, cwd: workspace, isolatedDir,
        systemPrompt: WINDOWS_PROMPT, canUseTool, resume, base: windowsEnv(),
        stderr: text => log(`engine: ${String(text).trimEnd()}`),
      });
    },
    budget,
    brain: () => config.brain,
    alwaysAllow: () => config.alwaysAllow,
    onAlways: tool => {
      if (!config.alwaysAllow.includes(tool)) {
        config.alwaysAllow.push(tool);
        try {
          saveConfig(config, dir);
        } catch (e) {
          log(`could not save settings: ${e.message}`);
        }
      }
      log(`from now on, no need to ask about ${tool}`);
    },
    onSay: (text, kind) => send('say', {text: kind === 'problem' ? windowsWords(text) : text, kind}),
    onStatus: () => tellState(),
    onConfirm: (id, question) => {
      log(`asking: ${question}`);
      send('confirm', {id, question});
    },
    onSettled: id => send('settled', {id}),
    onInit: msg => {
      info.model = msg.model;
      for (const s of msg.mcp_servers ?? []) {
        if (s.status !== 'connected')
          log(`MCP server ${s.name}: ${s.status}`);
      }
      tellState();
    },
    onEngine: async engine => {
      if (config.brain !== 'claude-code' || fake)
        return;
      try {
        const account = await engine.accountInfo?.();
        if (account?.subscriptionType) {
          info.subscription = account.subscriptionType;
          tellState();
        }
      } catch (e) {
        // Only for the brain line; never a reason to fail.
      }
    },
    onSpend: () => tellState(),
    log,
  });

  if (budget)
    atEveryMidnight(tellState);
  log(`thinking with: ${describeBrain(config)}; apps: ${Object.keys(servers).join(', ') || 'none'}`);
  tellState();
  if (trouble)
    send('say', {text: `I couldn't read one of my settings files: ${trouble}`, kind: 'problem'});

  return {
    receive(message) {
      switch (message?.type) {
      case 'ask':
        mind.ask(message.text);   // answered later, through 'say'
        break;
      case 'answer':
        mind.answer(message.id, message.choice);
        break;
      case 'reset':
        mind.reset();
        break;
      case 'account':
        claudeCodeAccount().then(
          account => send('account', {account}),
          e => send('account', {error: e?.message ?? String(e)}));
        break;
      case 'stop':
        mind.shutdown();          // takes the engine (and its MCP servers) down too
        onStop();
        break;
      }
    },
  };
}

// Running as the app's child process (not imported by a test).
const port = process.parentPort;
if (port) {
  let agent = null;
  process.on('unhandledRejection', e => console.log(`unhandled: ${e?.stack ?? e}`));
  port.on('message', ({data}) => {
    if (data.type === 'start')
      agent = startAgent({port, start: data, onStop: () => process.exit(0)});
    else
      agent?.receive(data);
  });
}
