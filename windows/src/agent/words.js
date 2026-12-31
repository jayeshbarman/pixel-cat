// The shared agent code (agent/) explains problems with Linux commands. On
// Windows the same settings live behind the tray icon, so say that instead.
// tests/windows-agent.test.js checks every message, so a new one can't slip by.
import {SYSTEM_PROMPT} from '../../../agent/persona.js';

const WHERE = "right-click my tray icon, then The cat's brain";

export function windowsWords(text) {
  return text
    .replace(/(?:In the pixel-cat folder run|Run): cd agent && npm run brain.*$/, `To do that, ${WHERE}.`)
    .replace(/ with: cd agent && npm run brain.*$/, `: ${WHERE}.`)
    .replace(/\(Details: journalctl[^)]*\)/, '(Details are in agent.log, in my settings folder.)')
    .replace(/:\s+npm run brain -- api-key/, '.');
}

export const WINDOWS_PROMPT = SYSTEM_PROMPT.replace(
  'in a little box in the top bar', 'in a little box on their screen');
