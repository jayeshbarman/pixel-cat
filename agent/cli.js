// `npm run brain` and `npm run mcp`: choose what the cat thinks with and which
// apps (MCP servers) it may use. Settings go to ~/.config/pixel-cat/, keys to
// the GNOME keyring, and the agent is restarted to pick up any change.
import {execFile} from 'node:child_process';
import os from 'node:os';
import readline from 'node:readline';
import {Writable} from 'node:stream';
import Anthropic from '@anthropic-ai/sdk';
import {query} from '@anthropic-ai/claude-agent-sdk';
import {
  configDir, loadConfig, saveConfig, loadMcpRaw, saveMcp, serverProblem, problemWith,
  parseMcpAdd, isHttpUrl, EFFORTS,
} from './config.js';
import {API_MODEL, describeBrain, modelFor, WEB_TOOLS, POLICY_NOTE} from './brain.js';
import {KEY_NAMES, storeSecret, clearSecret} from './credentials.js';

const BRAIN_HELP = `What the cat thinks with:
  npm run brain                         show the current setup
  npm run brain -- api-key              an Anthropic API key (asks for it; paid per use;
                                        the choice Anthropic's docs recommend for apps)
  npm run brain -- claude-code          your Claude Code login (see the note it shows)
  npm run brain -- custom URL MODEL     any Anthropic-compatible endpoint (asks for its key)
                   [--x-api-key]        ...if it wants "x-api-key" instead of "Authorization: Bearer"
  npm run brain -- model NAME|default   pick the model
  npm run brain -- effort low|medium|high|xhigh|max
  npm run brain -- budget DOLLARS       daily cap for the API-key brain
  npm run brain -- web on|off           web search and reading web pages
  npm run brain -- forget TOOL          ask again before using TOOL
  npm run brain -- clear-keys           remove the cat's keys from the keyring`;

const MCP_HELP = `The apps (MCP servers) the cat may use:
  npm run mcp                                       list them
  npm run mcp -- add [--env K=V]... NAME COMMAND [ARGS...]      a local server
  npm run mcp -- add [--header "K: V"]... [--sse] NAME URL     a remote server
  npm run mcp -- add-json NAME 'JSON'               same format as Claude Code's .mcp.json
  npm run mcp -- remove NAME
The cat asks you before every action an app would take, unless you said "Always".`;

class UsageError extends Error {
  usage = true;
}

function askHidden(question) {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted)
        process.stdout.write(chunk, encoding);
      done();
    },
  });
  const rl = readline.createInterface({input: process.stdin, output, terminal: !!process.stdin.isTTY});
  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
    muted = true;   // the prompt is out; hide what is typed after it
  });
}

function restartAgent() {
  return new Promise(resolve => {
    execFile('systemctl', ['--user', 'try-restart', 'pixel-cat-agent.service'], error => {
      console.log(error
        ? 'Restart the agent to use this: systemctl --user restart pixel-cat-agent'
        : 'The agent picked up the change.');
      resolve();
    });
  });
}

async function save(config) {
  saveConfig(config);
  const saved = loadConfig();
  console.log(`The cat now thinks with: ${describeBrain(saved)}`);
  const problem = problemWith(saved);
  if (problem)
    console.log(`Note: ${problem}.`);
  await restartAgent();
}

// Ask Claude Code's engine which account it sees. Free: nothing goes to a model.
async function claudeCodeAccount() {
  let release;
  const idle = {
    async *[Symbol.asyncIterator]() {
      await new Promise(resolve => {
        release = resolve;
      });
    },
  };
  const env = {...process.env};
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

// Best effort: can we reach the endpoint with this key?
async function probeCustom(url, key, authHeader) {
  const headers = {'anthropic-version': '2023-06-01'};
  if (key)
    headers[authHeader === 'x-api-key' ? 'x-api-key' : 'authorization'] =
      authHeader === 'x-api-key' ? key : `Bearer ${key}`;
  try {
    const res = await fetch(new URL('v1/models', `${url}/`), {headers, signal: AbortSignal.timeout(10000)});
    console.log(res.ok
      ? 'The endpoint answered.'
      : `The endpoint answered ${res.status}; if chatting fails, check the URL and key.`);
  } catch (e) {
    console.log(`Couldn't reach it (${e.message}); if chatting fails, check the URL.`);
  }
}

function describeServer(server) {
  const hidden = obj => Object.keys(obj ?? {}).join(', ');
  if (server.url) {
    const extra = server.headers ? ` (headers: ${hidden(server.headers)})` : '';
    return `${server.type ?? 'http'}: ${server.url}${extra}`;
  }
  const extra = server.env ? ` (env: ${hidden(server.env)})` : '';
  return `local: ${[server.command, ...(server.args ?? [])].join(' ')}${extra}`;
}

function show(config) {
  if (!config.brain) {
    console.log('Brain:   not chosen yet. Pick one:\n');
    console.log(BRAIN_HELP.split('\n').slice(2, 7).join('\n'));
    console.log('');
    listMcp();
    return;
  }
  const model = modelFor(config) ?? "your plan's default model";
  console.log(`Brain:   ${describeBrain(config)}${config.brain === 'claude-code' && !config.model ? ` (${model})` : ''}`);
  console.log(`Effort:  ${config.brain === 'custom' ? 'not sent to custom endpoints' : config.effort}`);
  if (config.brain === 'api-key')
    console.log(`Budget:  $${config.dailyUsd.toFixed(2)} a day`);
  console.log(`Web:     ${config.webTools ? `on (${WEB_TOOLS.join(', ')})` : 'off'}`);
  console.log(`Never asks about: ${config.alwaysAllow.length ? config.alwaysAllow.join(', ') : 'nothing'}`);
  listMcp();
  console.log(`Settings: ${configDir()}/agent.json and mcp.json`);
}

function listMcp() {
  const servers = loadMcpRaw();
  const names = Object.keys(servers);
  console.log(names.length ? 'Apps (MCP servers):' : 'Apps (MCP servers): none yet');
  for (const name of names) {
    const why = serverProblem(name, servers[name]);
    console.log(`  ${name.padEnd(14)} ${why ? `(ignored: ${why})` : describeServer(servers[name])}`);
  }
}

async function brain([what, ...rest]) {
  const config = loadConfig();
  switch (what) {
  case undefined:
  case 'show':
    show(config);
    return;

  case 'claude-code': {
    console.log(`${POLICY_NOTE}\n`);
    process.stdout.write('Looking for your Claude Code login... ');
    try {
      const account = await claudeCodeAccount();
      if (!account?.subscriptionType && !account?.email) {
        console.log('none found.\nOpen Claude Code, sign in (/login), then run this again.');
        process.exitCode = 1;
        return;
      }
      console.log(`found (${account.subscriptionType ?? 'signed in'}).`);
    } catch (e) {
      console.log(`couldn't check (${e.message}); using it anyway.`);
    }
    config.brain = 'claude-code';
    config.model = '';
    await save(config);
    return;
  }

  case 'api-key': {
    console.log('Paste your Anthropic API key (Claude Console at platform.claude.com, API keys page).');
    console.log('It goes into your GNOME keyring, never into a file.');
    const key = await askHidden('API key: ');
    if (!key || /\s/.test(key))
      throw new UsageError('That does not look like a key, so nothing changed.');
    await storeSecret(KEY_NAMES['api-key'], key);
    process.stdout.write(`Checking that it can use ${API_MODEL}... `);
    try {
      await new Anthropic({apiKey: key, timeout: 20000, maxRetries: 1}).models.retrieve(API_MODEL);
      console.log('yes.');
    } catch (e) {
      console.log(`no: ${e?.message ?? e}`);
      process.exitCode = 1;
      return;
    }
    config.brain = 'api-key';
    config.model = '';
    await save(config);
    return;
  }

  case 'custom': {
    const [url, model, ...flags] = rest;
    if (!url || !model)
      throw new UsageError('Usage: npm run brain -- custom URL MODEL [--x-api-key]');
    if (!isHttpUrl(url))
      throw new UsageError(`"${url}" is not an http(s) URL.`);
    const authHeader = flags.includes('--x-api-key') ? 'x-api-key' : 'bearer';
    console.log(`Paste the key for ${new URL(url).host} (leave it empty if none is needed).`);
    const key = await askHidden('Key: ');
    if (key)
      await storeSecret(KEY_NAMES.custom, key);
    else
      await clearSecret(KEY_NAMES.custom).catch(() => {});
    await probeCustom(url.replace(/\/+$/, ''), key, authHeader);
    Object.assign(config, {brain: 'custom', baseUrl: url, model, authHeader});
    await save(config);
    return;
  }

  case 'model': {
    const [name] = rest;
    if (!name)
      throw new UsageError('Usage: npm run brain -- model NAME|default');
    if (name === 'default' && config.brain === 'custom')
      throw new UsageError('The custom brain needs a model name.');
    config.model = name === 'default' ? '' : name;
    await save(config);
    return;
  }

  case 'effort':
    if (!EFFORTS.includes(rest[0]))
      throw new UsageError(`Usage: npm run brain -- effort ${EFFORTS.join('|')}`);
    config.effort = rest[0];
    await save(config);
    return;

  case 'budget': {
    const dollars = Number(rest[0]);
    if (!(dollars > 0))
      throw new UsageError('Usage: npm run brain -- budget DOLLARS   (for example 5)');
    config.dailyUsd = dollars;
    await save(config);
    return;
  }

  case 'web':
    if (!['on', 'off'].includes(rest[0]))
      throw new UsageError('Usage: npm run brain -- web on|off');
    config.webTools = rest[0] === 'on';
    await save(config);
    return;

  case 'forget': {
    const [tool] = rest;
    if (!tool || !config.alwaysAllow.includes(tool))
      throw new UsageError(`Nothing to forget. Never asks about: ${config.alwaysAllow.join(', ') || 'nothing'}`);
    config.alwaysAllow = config.alwaysAllow.filter(t => t !== tool);
    await save(config);
    return;
  }

  case 'clear-keys':
    for (const name of Object.values(KEY_NAMES))
      await clearSecret(name);
    console.log('Removed the cat\'s keys from the keyring.');
    return;

  default:
    throw new UsageError(BRAIN_HELP);
  }
}

async function mcp([what, ...rest]) {
  const servers = loadMcpRaw();
  switch (what) {
  case undefined:
  case 'list':
    listMcp();
    return;

  case 'add':
  case 'add-json': {
    let name;
    let server;
    if (what === 'add') {
      try {
        ({name, server} = parseMcpAdd(rest));
      } catch (e) {
        throw new UsageError(`${e.message}\n\n${MCP_HELP}`);
      }
    } else {
      [name] = rest;
      try {
        server = JSON.parse(rest[1] ?? '');
      } catch (e) {
        throw new UsageError(`That JSON doesn't parse: ${e.message}`);
      }
    }
    const why = serverProblem(name ?? '', server);
    if (why)
      throw new UsageError(`Can't add "${name}": ${why}.`);
    const replacing = name in servers;
    servers[name] = server;
    saveMcp(servers);
    console.log(`${replacing ? 'Updated' : 'Added'} ${name}: ${describeServer(server)}`);
    console.log('The cat will ask you before each action it takes with it.');
    await restartAgent();
    return;
  }

  case 'remove': {
    const [name] = rest;
    if (!name || !(name in servers))
      throw new UsageError(`No app called "${name ?? ''}". See: npm run mcp`);
    delete servers[name];
    saveMcp(servers);
    console.log(`Removed ${name}.`);
    await restartAgent();
    return;
  }

  default:
    throw new UsageError(MCP_HELP);
  }
}

const [area, ...args] = process.argv.slice(2);
const run = area === 'mcp' ? mcp : brain;
run(args).catch(e => {
  console.error(e?.usage ? e.message : `Error: ${e?.message ?? e}`);
  process.exitCode = 1;
});
