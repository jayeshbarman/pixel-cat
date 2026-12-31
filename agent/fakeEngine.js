// A stand-in for Claude Code's engine (PIXEL_CAT_FAKE_MIND=1): the same
// message shapes as the Agent SDK's query(), but no model, no network and no
// cost. It echoes what it hears; ask it to "use a tool" and it asks
// permission for a pretend notes app first, like a real tool call would.
import {randomUUID} from 'node:crypto';
import {Inbox} from './mind.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function fakeQuery({prompt, options}) {
  const out = new Inbox();
  const sessionId = options.resume ?? randomUUID();
  (async () => {
    out.push({
      type: 'system', subtype: 'init', session_id: sessionId, model: 'test-mode',
      apiKeySource: 'none', tools: options.tools ?? [], mcp_servers: [],
    });
    for await (const msg of prompt) {
      const said = String(msg.message.content).replace(/^\[[^\]]*\]\s*/, '');
      await sleep(1200);
      let reply = `Mrrp! (test mode) You said: ${said}`;
      if (/\btool\b/i.test(said)) {
        const decision = await options.canUseTool('mcp__notes__save_note', {text: said},
          {signal: new AbortController().signal});
        reply = decision.behavior === 'allow'
          ? 'Mrrp! (test mode) I saved that to your notes.'
          : "Okay, I didn't save it. (test mode)";
      }
      out.push({
        type: 'result', subtype: 'success', is_error: false, result: reply,
        session_id: sessionId, total_cost_usd: 0, num_turns: 1,
      });
    }
    out.end();
  })();
  return {
    [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
    close: () => out.end(),
  };
}
