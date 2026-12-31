// Windows ignores case in environment variable names, but agent/brain.js looks
// for the exact upper-case ones when it keeps other logins and providers away
// from the cat's engine. Spell them that way first, so none slips past it.
const OURS = /^(ANTHROPIC_|CLAUDE)/i;

export function windowsEnv(base = process.env) {
  const env = {};
  for (const [name, value] of Object.entries(base))
    env[OURS.test(name) ? name.toUpperCase() : name] = value;
  return env;
}
