// Turning a tool call into a question a person can answer, and remembering
// the tools they said never need asking. Pure functions.
//
// Tool names: built-in tools are plain ("WebSearch"); tools from MCP servers
// are "mcp__<server>__<tool>". Everything here is shown to the human, and the
// names and inputs come from the model or from MCP servers, so it is only
// ever used as plain text (never markup) and kept short.

export const CHOICES = ['allow', 'always', 'deny'];
const MAX_QUESTION = 260;

export function splitToolName(name) {
  const parts = String(name).split('__');
  if (parts[0] === 'mcp' && parts.length >= 3)
    return {server: parts[1], tool: parts.slice(2).join('__')};
  return {server: null, tool: String(name)};
}

function clip(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// "to: alex, text: “see you at 6”" — the first few fields, briefly.
export function summarize(input, max = 160) {
  if (!input || typeof input !== 'object')
    return '';
  const parts = [];
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null || value === '')
      continue;
    const shown = typeof value === 'string'
      ? `“${clip(value, 60)}”`
      : clip(JSON.stringify(value), 60);
    parts.push(`${key}: ${shown}`);
    if (parts.join(', ').length > max)
      break;
  }
  return clip(parts.join(', '), max);
}

// The question the cat asks before a tool runs.
export function describeToolCall(name, input = {}) {
  const {server, tool} = splitToolName(name);
  let question;
  if (name === 'WebSearch' && typeof input.query === 'string')
    question = `Search the web for “${clip(input.query, 120)}”?`;
  else if (name === 'WebFetch' && typeof input.url === 'string')
    question = `Open ${clip(input.url, 120)}?`;
  else if (server) {
    const details = summarize(input);
    question = `Use ${server} → ${tool}${details ? ` (${details})` : ''}?`;
  } else {
    const details = summarize(input);
    question = `Use ${tool}${details ? ` (${details})` : ''}?`;
  }
  return clip(question, MAX_QUESTION);
}

// Rules: an exact tool name, "mcp__server" (every tool of that server), or a
// prefix ending in "*".
export function isAlwaysAllowed(name, rules = []) {
  const {server} = splitToolName(name);
  return rules.some(rule =>
    rule === name ||
    (server && rule === `mcp__${server}`) ||
    (rule.endsWith('*') && name.startsWith(rule.slice(0, -1))));
}
