import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalize, problemWith, serverProblem, loadConfig, saveConfig, loadMcp, loadMcpRaw,
  saveMcp, parseMcpAdd, DEFAULTS,
} from '../agent/config.js';
import {describeToolCall, isAlwaysAllowed, splitToolName, summarize} from '../agent/permissions.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-cat-config-'));
}

test('no settings file: no brain yet, until you choose one', () => {
  const dir = tempDir();
  try {
    assert.deepEqual(loadConfig(dir), normalize({}));
    assert.equal(loadConfig(dir).brain, '');
    assert.match(problemWith(loadConfig(dir)), /no brain/);
    assert.equal(problemWith(normalize({brain: 'claude-code'})), null);
  } finally {
    fs.rmSync(dir, {recursive: true});
  }
});

test('hand-edited nonsense falls back to safe values', () => {
  const c = normalize({brain: 'gpt', effort: 'extreme', dailyUsd: -3, webTools: 'yes',
    baseUrl: 'ftp://x', alwaysAllow: ['WebSearch', 7, 'WebSearch', ' ']});
  assert.equal(c.brain, DEFAULTS.brain);
  assert.equal(c.effort, DEFAULTS.effort);
  assert.equal(c.dailyUsd, DEFAULTS.dailyUsd);
  assert.equal(c.webTools, true);
  assert.equal(c.baseUrl, '');
  assert.deepEqual(c.alwaysAllow, ['WebSearch']);
});

test('a custom brain needs both a URL and a model', () => {
  assert.match(problemWith(normalize({brain: 'custom'})), /URL/);
  assert.match(problemWith(normalize({brain: 'custom', baseUrl: 'https://x.io'})), /model/);
  assert.equal(problemWith(normalize({brain: 'custom', baseUrl: 'https://x.io', model: 'm'})), null);
});

test('settings round-trip through a private file', () => {
  const dir = tempDir();
  try {
    saveConfig({...normalize({}), brain: 'api-key', effort: 'high'}, dir);
    assert.equal(loadConfig(dir).effort, 'high');
    assert.equal(fs.statSync(path.join(dir, 'agent.json')).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, {recursive: true});
  }
});

test('MCP servers use the .mcp.json shapes; bad entries are skipped, not fatal', () => {
  assert.equal(serverProblem('notes', {command: 'npx', args: ['-y', 'notes-mcp']}), null);
  assert.equal(serverProblem('gh', {type: 'http', url: 'https://api.example/mcp', headers: {Authorization: 'Bearer x'}}), null);
  assert.equal(serverProblem('old', {type: 'sse', url: 'https://x.io/sse'}), null);
  assert.match(serverProblem('bad name!', {command: 'x'}), /letters/);
  assert.match(serverProblem('x', {type: 'stdio'}), /command/);
  assert.match(serverProblem('x', {type: 'http', url: 'notaurl'}), /url/);
  assert.match(serverProblem('x', {command: 'x', args: 'one string'}), /args/);
  assert.match(serverProblem('x', {command: 'x', env: {A: 1}}), /env/);
  assert.match(serverProblem('x', {type: 'websocket', url: 'wss://x'}), /unknown type/);

  const dir = tempDir();
  try {
    saveMcp({good: {command: 'notes-mcp'}, broken: {type: 'http'}}, dir);
    const {servers, skipped} = loadMcp(dir);
    assert.deepEqual(Object.keys(servers), ['good']);
    assert.equal(skipped.length, 1);
    assert.deepEqual(Object.keys(loadMcpRaw(dir)), ['good', 'broken'], 'editing keeps every entry');
    assert.equal(fs.statSync(path.join(dir, 'mcp.json')).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, {recursive: true});
  }
});

test('"npm run mcp -- add" understands local and remote servers', () => {
  assert.deepEqual(parseMcpAdd(['notes', 'npx', '-y', '@acme/notes-mcp', '--verbose']), {
    name: 'notes', server: {type: 'stdio', command: 'npx', args: ['-y', '@acme/notes-mcp', '--verbose']},
  });
  assert.deepEqual(parseMcpAdd(['--env', 'TOKEN=abc=d', 'gh', 'gh-mcp']).server,
    {type: 'stdio', command: 'gh-mcp', env: {TOKEN: 'abc=d'}});
  assert.deepEqual(parseMcpAdd(['--header', 'Authorization: Bearer t', 'remote', 'https://x.io/mcp']).server,
    {type: 'http', url: 'https://x.io/mcp', headers: {Authorization: 'Bearer t'}});
  assert.equal(parseMcpAdd(['--sse', 'old', 'https://x.io/sse']).server.type, 'sse');
  assert.throws(() => parseMcpAdd(['--frobnicate', 'x', 'y']), /Unknown option/);
  assert.throws(() => parseMcpAdd(['--env', 'NOEQUALS', 'x', 'y']), /KEY=VALUE/);
  assert.throws(() => parseMcpAdd(['lonely']), /NAME/);
  assert.throws(() => parseMcpAdd(['r', 'https://x.io', 'extra']), /no extra/);
});

test('tool calls become short questions a person can answer', () => {
  assert.equal(describeToolCall('WebSearch', {query: 'weather in Pune'}),
    'Search the web for “weather in Pune”?');
  assert.equal(describeToolCall('WebFetch', {url: 'https://example.com/a'}), 'Open https://example.com/a?');
  assert.equal(describeToolCall('mcp__slack__post_message', {channel: '#home', text: 'hi'}),
    'Use slack → post_message (channel: “#home”, text: “hi”)?');
  assert.equal(describeToolCall('mcp__x__y', {}), 'Use x → y?');
  const long = describeToolCall('mcp__mail__send', {body: 'word '.repeat(200)});
  assert.ok(long.length <= 260 && long.includes('…'), 'long inputs are clipped');
  assert.deepEqual(splitToolName('mcp__my_app__do__it'), {server: 'my_app', tool: 'do__it'});
  assert.equal(summarize({a: null, b: '', c: 3}), 'c: 3');
});

test('always-allow rules: exact tool, whole server, or a prefix with *', () => {
  assert.ok(isAlwaysAllowed('WebSearch', ['WebSearch']));
  assert.ok(isAlwaysAllowed('mcp__notes__save', ['mcp__notes']));
  assert.ok(isAlwaysAllowed('mcp__notes__save', ['mcp__notes__*']));
  assert.ok(!isAlwaysAllowed('mcp__notes2__save', ['mcp__notes']));
  assert.ok(!isAlwaysAllowed('WebFetch', ['WebSearch']));
});
