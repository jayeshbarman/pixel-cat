// The cat's keys: ANTHROPIC_API_KEY when it is set (for example in
// ~/.config/pixel-cat/agent.env), otherwise the GNOME keyring, where
// `npm run brain` puts them. The Claude Code login brain needs no key.
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const HELPER = fileURLToPath(new URL('./keyring-helper.js', import.meta.url));
export const KEY_NAMES = {'api-key': 'anthropic-api-key', 'custom': 'custom-api-key'};

function runHelper(command, name, input) {
  return new Promise(resolve => {
    const child = execFile('gjs', ['-m', HELPER, command, name], {timeout: 15000},
      (error, stdout, stderr) => resolve({ok: !error, code: error?.code ?? 0, stdout, stderr}));
    if (input !== undefined)
      child.stdin.end(`${input}\n`);
  });
}

async function check(promise) {
  const result = await promise;
  if (!result.ok)
    throw new Error(result.stderr.trim() || `keyring helper failed (${result.code})`);
}

export async function readSecret(name) {
  const {ok, stdout} = await runHelper('lookup', name);
  return ok ? stdout.trim() || null : null;
}

export const storeSecret = (name, value) => check(runHelper('store', name, value));
export const clearSecret = name => check(runHelper('clear', name));

// The key a brain needs, or '' when it needs none (the Claude Code login).
export async function secretFor(brain, env = process.env) {
  if (brain === 'api-key')
    return env.ANTHROPIC_API_KEY?.trim() || await readSecret(KEY_NAMES['api-key']) || null;
  if (brain === 'custom')
    return await readSecret(KEY_NAMES.custom) || '';
  return '';
}
