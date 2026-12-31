import test from 'node:test';
import assert from 'node:assert/strict';
import {engineEnv, engineOptions, modelFor, describeBrain, API_MODEL} from '../agent/brain.js';
import {normalize} from '../agent/config.js';

const BASE = {
  PATH: '/usr/bin', HOME: '/home/me',
  ANTHROPIC_API_KEY: 'stray-key', ANTHROPIC_BASE_URL: 'https://stray.example',
  CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_EFFORT_LEVEL: 'max',
  CLAUDE_CODE_OAUTH_TOKEN: 'login-token',
};
const ISOLATED = '/home/me/.local/share/pixel-cat/engine';

test('the Claude Code login brain gets no key and nothing that could override the login', () => {
  const env = engineEnv(normalize({brain: 'claude-code'}), '', {base: BASE, isolatedDir: ISOLATED});
  assert.equal(env.ANTHROPIC_API_KEY, undefined, 'a stray key would replace the login');
  assert.equal(env.ANTHROPIC_BASE_URL, undefined);
  assert.equal(env.CLAUDE_CONFIG_DIR, undefined, 'it needs your normal ~/.claude');
  assert.equal(env.CLAUDE_CODE_USE_BEDROCK, undefined, 'a cloud provider switch outranks every login');
  assert.equal(env.CLAUDE_CODE_EFFORT_LEVEL, undefined, 'would override the chosen effort');
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, 'login-token', 'a token is a way to use your own login');
  assert.equal(env.PATH, '/usr/bin', 'everything else is kept');
  assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1');
  assert.equal(env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, '1', 'no hidden memory between chats');
  assert.equal(env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false', 'your claude.ai connectors stay out');
});

test('the API-key brain uses its key and cannot see your Claude login', () => {
  const env = engineEnv(normalize({brain: 'api-key'}), 'sk-ant-real', {base: BASE, isolatedDir: ISOLATED});
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-ant-real');
  assert.equal(env.CLAUDE_CONFIG_DIR, ISOLATED);
  assert.equal(env.ANTHROPIC_BASE_URL, undefined);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined, 'no login token next to a key');
});

test('a custom brain sends its own URL, key and model, never your login', () => {
  const config = normalize({brain: 'custom', baseUrl: 'https://llm.example/anthropic/', model: 'glm-4.6'});
  const env = engineEnv(config, 'their-key', {base: BASE, isolatedDir: ISOLATED});
  assert.equal(env.ANTHROPIC_BASE_URL, 'https://llm.example/anthropic', 'trailing slash trimmed');
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'their-key', 'Authorization: Bearer by default');
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  for (const name of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'])
    assert.equal(env[name], 'glm-4.6', name);
  assert.equal(env.CLAUDE_CONFIG_DIR, ISOLATED);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined, 'your login token never goes to a custom URL');
});

test('a custom brain can use the x-api-key header, and always sends some credential', () => {
  const config = normalize({brain: 'custom', baseUrl: 'http://localhost:4000', model: 'm', authHeader: 'x-api-key'});
  assert.equal(engineEnv(config, 'k', {base: {}, isolatedDir: ISOLATED}).ANTHROPIC_API_KEY, 'k');
  const keyless = engineEnv(normalize({...config, authHeader: 'bearer'}), '', {base: {}, isolatedDir: ISOLATED});
  assert.equal(keyless.ANTHROPIC_AUTH_TOKEN, 'none', 'with no credential the engine would look for a login');
});

test('engine options keep the cat in its own sandbox and every action behind a yes', () => {
  const canUseTool = async () => ({behavior: 'deny', message: 'x'});
  const options = engineOptions({
    config: normalize({brain: 'claude-code'}), mcpServers: {notes: {command: 'notes-mcp'}}, cwd: '/w',
    isolatedDir: ISOLATED, systemPrompt: 'P', canUseTool, base: {},
  });
  assert.deepEqual(options.settingSources, [], 'none of your Claude Code settings or plugins');
  assert.equal(options.strictMcpConfig, true, 'only the cat\'s own apps');
  assert.deepEqual(options.tools, ['WebSearch', 'WebFetch'], 'no shell, no files');
  assert.equal(options.allowedTools, undefined, 'nothing may skip the cat\'s own check');
  assert.equal(options.permissionMode, 'default', 'not auto mode: you decide');
  assert.equal(options.canUseTool, canUseTool);
  assert.deepEqual(options.mcpServers, {notes: {command: 'notes-mcp'}});
  assert.equal(options.effort, 'low');
  assert.equal(options.model, undefined, 'Claude Code login: your plan\'s default model');
  assert.equal(options.resume, undefined);
});

test('web tools can be switched off, and custom brains get no effort setting', () => {
  const off = engineOptions({config: normalize({brain: 'claude-code', webTools: false}), base: {}});
  assert.deepEqual(off.tools, []);
  const custom = engineOptions({config: normalize({brain: 'custom', baseUrl: 'https://x.io', model: 'm'}), base: {}});
  assert.equal(custom.effort, undefined);
  assert.equal(custom.model, 'm');
});

test('model defaults: Opus 5.5 for an API key, your choice otherwise', () => {
  assert.equal(modelFor(normalize({brain: 'api-key'})), API_MODEL);
  assert.equal(modelFor(normalize({brain: 'api-key', model: 'claude-sonnet-5-5'})), 'claude-sonnet-5-5');
  assert.equal(modelFor(normalize({brain: 'claude-code'})), undefined);
  assert.equal(modelFor(normalize({brain: 'claude-code', model: 'opus'})), 'opus');
});

test('the menu line says what the cat thinks with', () => {
  assert.equal(describeBrain(normalize({})), 'not chosen yet');
  assert.equal(describeBrain(normalize({brain: 'claude-code'}), {subscription: 'Claude Max', model: 'claude-opus-5-5'}),
    'Claude Code login (Claude Max) · claude-opus-5-5');
  assert.equal(describeBrain(normalize({brain: 'claude-code'})), 'Claude Code login');
  assert.equal(describeBrain(normalize({brain: 'api-key'})), 'Anthropic API key · claude-opus-5-5');
  assert.equal(describeBrain(normalize({brain: 'custom', baseUrl: 'https://api.z.ai/api/anthropic', model: 'glm-4.6'})),
    'glm-4.6 at api.z.ai');
});
