// What `npm run brain` does on Linux (agent/cli.js), for the setup window: check
// the choice, store the key, save the settings. Nothing is saved unless all of
// it is good.
import {
  BRAINS, EFFORTS, AUTH_HEADERS, isHttpUrl, loadConfig, normalize, saveConfig, loadMcpRaw, serverProblem,
} from '../../agent/config.js';
import {API_MODEL} from '../../agent/brain.js';
import {cleanAgentFiles} from './bom.js';
import {KEY_NAMES} from './keys.js';

const no = message => ({ok: false, message});
const yes = message => ({ok: true, message});
const trimmed = value => String(value ?? '').trim();

// Can this key use the cat's model? Throws with the reason if not. Free.
export async function checkAnthropicKey(key) {
  const res = await fetch(`https://api.anthropic.com/v1/models/${API_MODEL}`, {
    headers: {'x-api-key': key, 'anthropic-version': '2023-06-01'},
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Anthropic answered ${res.status}`);
  }
}

// Best effort: can the custom endpoint be reached with this key?
export async function probeCustom(url, key, authHeader) {
  const headers = {'anthropic-version': '2023-06-01'};
  if (key && authHeader === 'x-api-key')
    headers['x-api-key'] = key;
  else if (key)
    headers.authorization = `Bearer ${key}`;
  try {
    const res = await fetch(new URL('v1/models', `${url}/`), {headers, signal: AbortSignal.timeout(10000)});
    return res.ok
      ? 'The endpoint answered.'
      : `The endpoint answered ${res.status}; if chatting fails, check the URL and key.`;
  } catch (e) {
    return `Couldn't reach it (${e.message}); if chatting fails, check the URL.`;
  }
}

// The saved settings, or fresh ones when agent.json has a typo in it: this is
// the window to repair that in, so it must always open.
export function configForSetup(dir) {
  cleanAgentFiles(dir);
  try {
    return {config: loadConfig(dir), problem: null};
  } catch (e) {
    return {config: normalize(), problem: `${e.message}. Saving here starts it afresh.`};
  }
}

// form: {brain, key, model, baseUrl, authHeader, effort, dailyUsd, webTools}
// deps: {dir, keys, checkKey(key), probe(url, key, header), findAccount()}
export async function applySetup(form, {dir, keys, checkKey, probe, findAccount}) {
  const {config} = configForSetup(dir);
  const key = trimmed(form.key);
  const model = trimmed(form.model);
  const dailyUsd = Number(form.dailyUsd);
  if (!BRAINS.includes(form.brain))
    return no('Choose what the cat thinks with.');
  if (!EFFORTS.includes(form.effort))
    return no('Choose how hard the cat should think.');
  if (!(dailyUsd > 0))
    return no('The daily limit must be more than 0 dollars.');
  if (/\s/.test(key))
    return no('That does not look like a key, so nothing changed.');

  let message = 'Saved.';
  if (form.brain === 'api-key') {
    const name = KEY_NAMES['api-key'];
    if (!key && !keys.read(name))
      return no('Paste your Anthropic API key first.');
    if (key) {
      try {
        await checkKey(key);
        keys.store(name, key);
      } catch (e) {
        return no(`That key didn't work: ${e.message}`);
      }
      message = 'The key works. Saved.';
    }
  } else if (form.brain === 'custom') {
    const baseUrl = trimmed(form.baseUrl).replace(/\/+$/, '');
    if (!isHttpUrl(baseUrl))
      return no('The address must start with https:// or http://');
    if (!model)
      return no('A custom brain needs a model name.');
    // A saved key belongs to the address it was typed for; never send it elsewhere.
    const sameAddress = config.brain === 'custom' && config.baseUrl === baseUrl;
    const authHeader = AUTH_HEADERS.includes(form.authHeader) ? form.authHeader : 'bearer';
    try {
      if (key)
        keys.store(KEY_NAMES.custom, key);
      else if (!sameAddress)
        keys.clear(KEY_NAMES.custom);
    } catch (e) {
      return no(e.message);
    }
    message = `Saved. ${await probe(baseUrl, keys.read(KEY_NAMES.custom), authHeader)}`;
    Object.assign(config, {baseUrl, authHeader});
  } else {
    try {
      const account = await findAccount();
      if (!account?.subscriptionType && !account?.email)
        return no('No Claude Code login found. Open Claude Code, sign in (/login), then try again.');
      message = `Found your login (${account.subscriptionType ?? 'signed in'}). Saved.`;
    } catch (e) {
      message = `Saved. (Couldn't check your login: ${e.message}.)`;
    }
  }
  Object.assign(config, {
    brain: form.brain, model, effort: form.effort, dailyUsd, webTools: form.webTools === true,
  });
  saveConfig(config, dir);
  return yes(message);
}

// Ask again before using this tool.
export function forgetTool(tool, dir) {
  const config = loadConfig(dir);
  config.alwaysAllow = config.alwaysAllow.filter(t => t !== tool);
  saveConfig(config, dir);
}

// One line per app in mcp.json. Names of variables and headers, never values.
export function describeApps(dir) {
  cleanAgentFiles(dir);
  try {
    const apps = Object.entries(loadMcpRaw(dir)).map(([name, server]) => {
      const why = serverProblem(name, server);
      if (why)
        return `${name}: ignored, ${why}`;
      const what = server.url ?? [server.command, ...(server.args ?? [])].join(' ');
      const secrets = Object.keys(server.headers ?? server.env ?? {}).join(', ');
      return `${name}: ${what}${secrets ? ` (with ${secrets})` : ''}`;
    });
    return {apps, problem: null};
  } catch (e) {
    return {apps: [], problem: e.message};
  }
}
