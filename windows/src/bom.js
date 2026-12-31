// Notepad on older Windows 10, and some editors, put an invisible mark (a BOM)
// at the start of a UTF-8 file, which JSON does not allow.
import fs from 'node:fs';
import path from 'node:path';

const BOM = '\uFEFF';

export const withoutBom = text => (text.startsWith(BOM) ? text.slice(1) : text);

// The shared code in agent/ reads these two itself, so take the mark out of
// the files before it does.
export function cleanAgentFiles(dir) {
  for (const name of ['agent.json', 'mcp.json']) {
    const file = path.join(dir, name);
    try {
      const text = fs.readFileSync(file, 'utf8');
      if (text.startsWith(BOM))
        fs.writeFileSync(file, withoutBom(text));
    } catch (e) {
      // Missing or locked: whoever reads it next says what is wrong.
    }
  }
}
