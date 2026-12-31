// Which login or endpoint the cat thinks with, turned into options for the
// Claude Agent SDK (Claude Code's engine):
//   claude-code  your Claude Code login (Pro/Max plan); nothing to set up
//   api-key      an Anthropic API key from the keyring; paid per use
//   custom       any endpoint that speaks Anthropic's Messages API, with its
//                own key and model: an LLM gateway such as LiteLLM, or a
//                provider's Anthropic-compatible URL
// Pure functions; main.js supplies the secret and the folders.

export const API_MODEL = 'claude-opus-5-5';
export const WEB_TOOLS = ['WebSearch', 'WebFetch'];
export const MAX_TURNS = 20;     // tool steps for one question before the cat stops
export const CLIENT_APP = 'pixel-cat/4.1';

// Nothing from our own environment may steer the engine to another login,
// provider or effort (CLAUDE_CODE_USE_* outranks every credential).
const SCRUB = /^(ANTHROPIC_|CLAUDE_CODE_USE_)|^CLAUDE_CODE_EFFORT_LEVEL$/;

export const POLICY_NOTE = `About thinking with your Claude Code login: Anthropic's docs say apps built
with the Claude Agent SDK should use an API key, and that subscription logins
are meant for ordinary use of Claude Code and Anthropic's own apps. They don't
clearly say whether your own personal tool may use your own login; for that
they suggest asking Anthropic. To stay clearly within the rules, use an API
key instead:  npm run brain -- api-key
(https://code.claude.com/docs/en/legal-and-compliance)`;

// The engine's environment. For the api-key and custom brains it gets its own
// empty config folder (isolatedDir), so it can't even see your Claude login
// (and never sends that login's token to a custom URL).
export function engineEnv(config, secret, {base = process.env, isolatedDir} = {}) {
  const env = {};
  for (const [name, value] of Object.entries(base)) {
    if (!SCRUB.test(name))
      env[name] = value;
  }
  env.CLAUDE_AGENT_SDK_CLIENT_APP = CLIENT_APP;
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';   // no telemetry from the cat
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';            // auto memory loads regardless of settingSources
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';            // your claude.ai connectors stay out (as strictMcpConfig)
  if (config.brain === 'api-key' || config.brain === 'custom')
    delete env.CLAUDE_CODE_OAUTH_TOKEN;                 // a login token must never reach these
  if (config.brain === 'api-key') {
    env.ANTHROPIC_API_KEY = secret;
    env.CLAUDE_CONFIG_DIR = isolatedDir;
  } else if (config.brain === 'custom') {
    env.ANTHROPIC_BASE_URL = config.baseUrl;
    // Always send *a* credential: with none, the engine would look for a login.
    const credential = secret || 'none';
    if (config.authHeader === 'x-api-key')
      env.ANTHROPIC_API_KEY = credential;
    else
      env.ANTHROPIC_AUTH_TOKEN = credential;
    // Every model the engine might pick (main, background, subagents) is yours.
    for (const name of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL',
      'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
      'CLAUDE_CODE_SUBAGENT_MODEL'])
      env[name] = config.model;
    env.CLAUDE_CONFIG_DIR = isolatedDir;
  }
  return env;
}

export function modelFor(config) {
  if (config.model)
    return config.model;
  if (config.brain === 'api-key')
    return API_MODEL;
  return undefined;    // Claude Code login: your plan's default model
}

export function engineOptions({
  config, mcpServers = {}, secret = '', cwd, isolatedDir, systemPrompt,
  canUseTool, resume, stderr, base,
}) {
  const options = {
    cwd,
    systemPrompt,
    settingSources: [],          // none of your Claude Code settings, CLAUDE.md or plugins
    strictMcpConfig: true,       // only the servers in ~/.config/pixel-cat/mcp.json
    mcpServers,
    tools: config.webTools ? [...WEB_TOOLS] : [],   // no shell, no files
    // No allowedTools: those would skip canUseTool entirely. Every call goes
    // through the cat's own check, which lets config.alwaysAllow through and
    // puts everything else to you.
    permissionMode: 'default',
    canUseTool,
    maxTurns: MAX_TURNS,
    env: engineEnv(config, secret, {base, isolatedDir}),
  };
  const model = modelFor(config);
  if (model)
    options.model = model;
  if (config.brain !== 'custom')  // other providers may not understand "effort"
    options.effort = config.effort;
  if (resume)
    options.resume = resume;
  if (stderr)
    options.stderr = stderr;
  return options;
}

function host(url) {
  try {
    return new URL(url).host;
  } catch (e) {
    return url;
  }
}

// One line for the menu, e.g. "Claude Code login (Claude Max) · claude-opus-5-5".
export function describeBrain(config, info = {}) {
  if (!config.brain)
    return 'not chosen yet';
  const model = info.model || modelFor(config);
  if (config.brain === 'api-key')
    return `Anthropic API key · ${model}`;
  if (config.brain === 'custom')
    return `${config.model} at ${host(config.baseUrl)}`;
  const plan = info.subscription ? ` (${info.subscription})` : '';
  return `Claude Code login${plan}${model ? ` · ${model}` : ''}`;
}
