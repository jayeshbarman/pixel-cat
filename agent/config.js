// The cat's settings, kept private in ~/.config/pixel-cat/:
//   agent.json  which brain it thinks with, the model, effort, budget, and
//               the tools you said never need asking about
//   mcp.json    the apps (MCP servers) it may use, in the same format as
//               Claude Code's .mcp.json: {"mcpServers": {"name": {...}}}
// Keys are never stored here; they live in the GNOME keyring.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BRAINS = ['claude-code', 'api-key', 'custom'];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const AUTH_HEADERS = ['bearer', 'x-api-key'];

export const DEFAULTS = Object.freeze({
  brain: '',                // not chosen yet: you pick one with `npm run brain`
  model: '',                // '' = the brain's own default
  baseUrl: '',              // custom brain only
  authHeader: 'bearer',     // custom brain: "Authorization: Bearer <key>" or "x-api-key: <key>"
  effort: 'low',            // quick chat; raise it for harder tasks
  dailyUsd: 2,              // api-key brain only (it is paid per use)
  webTools: true,           // let the cat search the web and read pages
  alwaysAllow: ['WebSearch'],
});

export function configDir(env = process.env) {
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'pixel-cat');
}

export function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

// Fill in defaults and drop anything malformed, so a hand-edited file can
// never crash the agent.
export function normalize(raw = {}) {
  const c = {...DEFAULTS, alwaysAllow: [...DEFAULTS.alwaysAllow]};
  if (BRAINS.includes(raw.brain))
    c.brain = raw.brain;
  if (typeof raw.model === 'string')
    c.model = raw.model.trim();
  if (typeof raw.baseUrl === 'string' && isHttpUrl(raw.baseUrl.trim()))
    c.baseUrl = raw.baseUrl.trim().replace(/\/+$/, '');
  if (AUTH_HEADERS.includes(raw.authHeader))
    c.authHeader = raw.authHeader;
  if (EFFORTS.includes(raw.effort))
    c.effort = raw.effort;
  if (Number.isFinite(raw.dailyUsd) && raw.dailyUsd > 0)
    c.dailyUsd = raw.dailyUsd;
  if (typeof raw.webTools === 'boolean')
    c.webTools = raw.webTools;
  if (Array.isArray(raw.alwaysAllow))
    c.alwaysAllow = [...new Set(raw.alwaysAllow.filter(t => typeof t === 'string' && t.trim()))];
  return c;
}

// Why this configuration can't be used, or null when it can.
export function problemWith(config) {
  if (!config.brain)
    return 'no brain has been chosen yet';
  if (config.brain === 'custom') {
    if (!config.baseUrl)
      return 'the custom brain needs a URL';
    if (!config.model)
      return 'the custom brain needs a model name';
  }
  return null;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT')
      return null;
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}

function writePrivateJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, {mode: 0o600});
  fs.renameSync(tmp, file);
}

export function loadConfig(dir = configDir()) {
  return normalize(readJson(path.join(dir, 'agent.json')) ?? {});
}

export function saveConfig(config, dir = configDir()) {
  writePrivateJson(path.join(dir, 'agent.json'), normalize(config));
}

// --- MCP servers ---------------------------------------------------------

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;

// Why `server` can't be used, or null. Shapes as in Claude Code's .mcp.json:
//   {"command": "npx", "args": [...], "env": {...}}            (stdio)
//   {"type": "http" | "sse", "url": "https://...", "headers": {...}}
export function serverProblem(name, server) {
  if (!NAME.test(name))
    return 'names may use letters, digits, - and _ (up to 48)';
  if (!server || typeof server !== 'object')
    return 'not an object';
  const type = server.type ?? (server.url ? 'http' : 'stdio');
  if (type === 'stdio') {
    if (typeof server.command !== 'string' || !server.command.trim())
      return 'a local server needs a "command"';
    if (server.args !== undefined &&
        !(Array.isArray(server.args) && server.args.every(a => typeof a === 'string')))
      return '"args" must be a list of strings';
  } else if (type === 'http' || type === 'sse') {
    if (!isHttpUrl(server.url ?? ''))
      return 'a remote server needs an http(s) "url"';
  } else {
    return `unknown type "${type}" (use stdio, http or sse)`;
  }
  for (const field of ['env', 'headers']) {
    const v = server[field];
    if (v !== undefined && (typeof v !== 'object' || Array.isArray(v) ||
        !Object.values(v).every(x => typeof x === 'string')))
      return `"${field}" must map names to strings`;
  }
  return null;
}

// Every entry as written, good or bad (for editing without losing any).
export function loadMcpRaw(dir = configDir()) {
  const raw = readJson(path.join(dir, 'mcp.json'));
  const servers = raw?.mcpServers;
  return servers && typeof servers === 'object' && !Array.isArray(servers) ? {...servers} : {};
}

// Returns {servers, skipped}; bad entries are skipped, never fatal.
export function loadMcp(dir = configDir()) {
  const servers = {};
  const skipped = [];
  for (const [name, server] of Object.entries(loadMcpRaw(dir))) {
    const why = serverProblem(name, server);
    if (why)
      skipped.push(`${name}: ${why}`);
    else
      servers[name] = server;
  }
  return {servers, skipped};
}

export function saveMcp(servers, dir = configDir()) {
  writePrivateJson(path.join(dir, 'mcp.json'), {mcpServers: servers});
}

function usage(message) {
  return Object.assign(new Error(message), {usage: true});
}

// `npm run mcp -- add` arguments:
//   [--env K=V]... [--header "K: V"]... [--sse] NAME TARGET [ARGS...]
// TARGET is a URL (a remote server) or a command (a local server); everything
// after it is passed to the command untouched. Returns {name, server}.
export function parseMcpAdd(rest) {
  const env = {};
  const headers = {};
  let sse = false;
  let i = 0;
  for (; i < rest.length && rest[i].startsWith('--'); i++) {
    const flag = rest[i];
    if (flag === '--sse') {
      sse = true;
      continue;
    }
    if (flag !== '--env' && flag !== '--header')
      throw usage(`Unknown option ${flag}.`);
    const value = rest[++i];
    const cut = value?.indexOf(flag === '--env' ? '=' : ':') ?? -1;
    if (cut < 1)
      throw usage(flag === '--env' ? '--env needs KEY=VALUE' : '--header needs "Name: value"');
    if (flag === '--env')
      env[value.slice(0, cut)] = value.slice(cut + 1);
    else
      headers[value.slice(0, cut).trim()] = value.slice(cut + 1).trim();
  }
  const [name, target, ...args] = rest.slice(i);
  if (!name || !target)
    throw usage('Give a NAME and a COMMAND or URL.');
  let server;
  if (isHttpUrl(target)) {
    if (args.length)
      throw usage('A remote server takes no extra arguments.');
    server = {type: sse ? 'sse' : 'http', url: target};
    if (Object.keys(headers).length)
      server.headers = headers;
  } else {
    server = {type: 'stdio', command: target};
    if (args.length)
      server.args = args;
    if (Object.keys(env).length)
      server.env = env;
  }
  return {name, server};
}
