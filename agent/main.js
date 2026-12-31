// The Pixel Cat agent: the cat's thinking part. It runs in the background
// (a systemd user service, see install.sh), owns io.github.jayesh.PixelCatAgent
// on the session bus, and thinks with Claude Code's engine (the Claude Agent
// SDK) using the brain you chose:
//
//   npm run brain   which login / model it thinks with   (see config.js, brain.js)
//   npm run mcp     the apps (MCP servers) it may use
//
// Environment (e.g. in ~/.config/pixel-cat/agent.env):
//   ANTHROPIC_API_KEY      key for the api-key brain, instead of the keyring
//   PIXEL_CAT_FAKE_MIND=1  answer without any model, to try the cat's UI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {query} from '@anthropic-ai/claude-agent-sdk';
import {Mind} from './mind.js';
import {Budget, fileStore} from './budget.js';
import {configDir, loadConfig, saveConfig, loadMcp, problemWith} from './config.js';
import {engineOptions, describeBrain} from './brain.js';
import {secretFor} from './credentials.js';
import {SYSTEM_PROMPT} from './persona.js';
import {startService, BUS_NAME} from './dbusService.js';
import {fakeQuery} from './fakeEngine.js';

const FAKE = process.env.PIXEL_CAT_FAKE_MIND === '1';
const log = message => console.log(message);   // the journal adds timestamps

// ~/.local/share/pixel-cat/<name>: folders that belong to the cat alone.
function ownFolder(name) {
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const dir = path.join(base, 'pixel-cat', name);
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  return dir;
}

function usageFile() {
  const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'pixel-cat', 'usage.json');
}

// At each local midnight "spent today" drops to zero; tell listeners.
function atEveryMidnight(fn) {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => {
    fn();
    atEveryMidnight(fn);
  }, next - now).unref();
}

function withKind(message, kind) {
  return Object.assign(new Error(message), {kind});
}

async function main() {
  const dir = configDir();
  const config = loadConfig(dir);
  const {servers: mcpServers, skipped} = loadMcp(dir);
  for (const why of skipped)
    log(`mcp.json: skipped ${why}`);
  const configProblem = problemWith(config);
  if (configProblem)
    log(`settings problem: ${configProblem} (run: npm run brain)`);

  // Only the pay-per-use brain has a money cap; a plan has its own limits.
  const budget = config.brain === 'api-key' && !FAKE
    ? new Budget({limitUsd: config.dailyUsd, store: fileStore(usageFile())})
    : null;
  const workspace = ownFolder('workspace');   // the engine's working folder: empty
  const isolatedDir = ownFolder('engine');    // engine config without your Claude login

  const info = {};
  let service = null;
  const brainLine = () => (FAKE ? 'Test mode (no model)' : describeBrain(config, info));

  const mind = new Mind({
    query: FAKE ? fakeQuery : query,
    buildOptions: async ({canUseTool, resume}) => {
      if (configProblem && !FAKE)    // test mode needs no brain
        throw withKind(configProblem, config.brain ? 'config' : 'choose');
      const secret = FAKE ? '' : await secretFor(config.brain);
      if (secret === null)
        throw withKind('no key in the keyring', 'no-key');
      return engineOptions({
        config, mcpServers, secret, cwd: workspace, isolatedDir,
        systemPrompt: SYSTEM_PROMPT, canUseTool, resume,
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
    onSay: (text, kind) => service?.say(text, kind),
    onStatus: () => service?.statusChanged(),
    onConfirm: (id, question) => {
      log(`asking: ${question}`);
      service?.confirm(id, question);
    },
    onSettled: id => service?.settled(id),
    onInit: msg => {
      info.model = msg.model;
      for (const s of msg.mcp_servers ?? []) {
        if (s.status !== 'connected')
          log(`MCP server ${s.name}: ${s.status}`);
      }
      service?.brainChanged();
    },
    onEngine: async engine => {
      if (config.brain !== 'claude-code' || FAKE)
        return;
      try {
        const account = await engine.accountInfo?.();
        if (account?.subscriptionType) {
          info.subscription = account.subscriptionType;
          service?.brainChanged();
        }
      } catch (e) {
        // Only for the menu line; never a reason to fail.
      }
    },
    onSpend: () => service?.usageChanged(),
    log,
  });

  service = await startService({
    mind,
    state: {
      brain: brainLine,
      spentToday: () => budget?.spentToday(new Date()) ?? 0,
      dailyLimit: () => budget?.limitUsd ?? 0,
    },
    onLost: err => {
      log(`lost the session bus: ${err?.message ?? err}`);
      mind.shutdown();      // takes the engine (and its MCP servers) down too
      process.exit(1);
    },
  });
  const apps = Object.keys(mcpServers);
  log(`listening as ${BUS_NAME}: ${brainLine()}; effort ${config.effort}; ` +
    `apps: ${apps.length ? apps.join(', ') : 'none'}` +
    (budget ? `; daily cap $${budget.limitUsd.toFixed(2)}` : ''));
  if (budget)
    atEveryMidnight(() => service.usageChanged());

  const stop = () => {
    mind.shutdown();
    service.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

process.on('unhandledRejection', e => log(`unhandled: ${e?.stack ?? e}`));
main().catch(e => {
  log(`could not start: ${e?.message ?? e}`);
  process.exit(1);
});
