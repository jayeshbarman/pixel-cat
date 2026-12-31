import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Mind, Inbox, explain, problemKind, MAX_INPUT_CHARS,
} from '../agent/mind.js';
import {Budget} from '../agent/budget.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ok = (result, extra = {}) =>
  ({type: 'result', subtype: 'success', is_error: false, result, total_cost_usd: 0, ...extra});

// A stand-in for the Agent SDK's query(): same message shapes. `script` is
// called for each user message and returns the messages to send back; it may
// call options.canUseTool like the real engine does before running a tool.
function fakeEngine(script) {
  const starts = [];
  const received = [];
  function query({prompt, options}) {
    const out = new Inbox();
    const sessionId = options.resume ?? `s${starts.length + 1}`;
    starts.push({options, sessionId});
    (async () => {
      out.push({type: 'system', subtype: 'init', session_id: sessionId,
        model: options.model ?? 'claude-opus-5-5', mcp_servers: []});
      for await (const msg of prompt) {
        received.push(msg);
        const replies = await script(msg.message.content, {options, sessionId});
        for (const m of replies)
          out.push({session_id: sessionId, ...m});
      }
      out.end();
    })().catch(() => out.end());
    return {
      [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
      close: () => out.end(),
    };
  }
  return {query, starts, received};
}

function harness({script = text => [ok(`echo: ${text}`)], budget = null, brain = 'claude-code',
  buildOptions, clockStart = '2026-10-21T10:00:00', ...over} = {}) {
  const engine = fakeEngine(script);
  let t = new Date(clockStart);
  const said = [];
  const statuses = [];
  const questions = [];
  const settled = [];
  const always = [];
  const built = [];
  const mind = new Mind({
    query: engine.query,
    buildOptions: buildOptions ?? (async extra => {
      built.push(extra);
      return {model: 'claude-opus-5-5', canUseTool: extra.canUseTool, resume: extra.resume};
    }),
    budget,
    brain: () => brain,
    alwaysAllow: () => ['WebSearch', ...always],
    onAlways: tool => always.push(tool),
    now: () => t,
    onSay: (text, kind) => said.push({text, kind}),
    onStatus: s => statuses.push(s),
    onConfirm: (id, question) => questions.push({id, question}),
    onSettled: id => settled.push(id),
    ...over,
  });
  return {
    mind, engine, said, statuses, questions, settled, always, built,
    advance(ms) { t = new Date(t.getTime() + ms); },
  };
}

test('answers through the engine, one session for the whole chat', async () => {
  const h = harness();
  await h.mind.ask('hello');
  await h.mind.ask('again');
  assert.deepEqual(h.said.map(s => s.text),
    ['echo: [Wed, 21 Oct 2026, 10:00] hello', 'echo: [Wed, 21 Oct 2026, 10:00] again']);
  assert.equal(h.engine.starts.length, 1, 'the engine stayed warm between questions');
  assert.equal(h.built[0].resume, undefined, 'a brand-new chat');
  assert.deepEqual(h.engine.received[0].message, {role: 'user', content: '[Wed, 21 Oct 2026, 10:00] hello'});
  assert.equal(h.engine.received[0].parent_tool_use_id, null);
});

test('questions are answered one at a time, in order', async () => {
  const h = harness({script: async text => {
    await sleep(text.includes('slow') ? 30 : 1);
    return [ok(text.includes('slow') ? 'A' : 'B')];
  }});
  const first = h.mind.ask('slow one');
  const second = h.mind.ask('quick one');
  assert.equal(h.mind.status, 'thinking');
  await Promise.all([first, second]);
  assert.deepEqual(h.said.map(s => s.text), ['A', 'B']);
  assert.deepEqual(h.statuses, ['thinking', 'idle']);
});

test('blank questions are ignored and long ones are cut', async () => {
  const h = harness();
  await h.mind.ask('   ');
  assert.equal(h.engine.starts.length, 0);
  await h.mind.ask('x'.repeat(MAX_INPUT_CHARS + 50));
  const sent = h.engine.received[0].message.content;
  assert.equal(sent.length - sent.indexOf('] ') - 2, MAX_INPUT_CHARS);
});

test('an idle session closes, and the next question resumes it by id', async () => {
  const h = harness({idleCloseMs: 20});
  await h.mind.ask('one');
  await sleep(60);
  await h.mind.ask('two');
  assert.equal(h.engine.starts.length, 2, 'a fresh engine process');
  assert.equal(h.built[1].resume, 's1', 'but the same conversation');
});

test('after a quiet spell, and after reset, a brand-new chat starts', async () => {
  const h = harness();
  await h.mind.ask('one');
  h.advance(31 * 60 * 1000);
  await h.mind.ask('two');
  assert.equal(h.built.at(-1).resume, undefined);
  h.mind.reset();
  await h.mind.ask('three');
  assert.equal(h.engine.starts.length, 3);
  assert.equal(h.built.at(-1).resume, undefined);
});

test('a tool call is put to the human, and "allow" lets it run', async () => {
  const decisions = [];
  const h = harness({script: async (text, {options}) => {
    const d = await options.canUseTool('mcp__notes__save_note', {text: 'buy milk'},
      {signal: new AbortController().signal});
    decisions.push(d);
    return [ok(d.behavior === 'allow' ? 'saved' : 'not saved')];
  }});
  const answered = h.mind.ask('note: buy milk');
  while (!h.questions.length) await sleep(1);
  assert.equal(h.questions[0].question, 'Use notes → save_note (text: “buy milk”)?');
  assert.equal(h.mind.answer(h.questions[0].id, 'allow'), true);
  await answered;
  assert.deepEqual(decisions[0], {behavior: 'allow', updatedInput: {text: 'buy milk'}});
  assert.deepEqual(h.settled, [h.questions[0].id]);
  assert.equal(h.said[0].text, 'saved');
});

test('"no" is passed on to the engine as a refusal it must accept', async () => {
  const decisions = [];
  const h = harness({script: async (text, {options}) => {
    decisions.push(await options.canUseTool('mcp__mail__send', {to: 'a@b.c'}, {}));
    return [ok('fine')];
  }});
  const answered = h.mind.ask('mail them');
  while (!h.questions.length) await sleep(1);
  h.mind.answer(h.questions[0].id, 'deny');
  await answered;
  assert.equal(decisions[0].behavior, 'deny');
  assert.match(decisions[0].message, /said no/);
});

test('"always" is remembered, and that tool is not asked about again', async () => {
  const h = harness({script: async (text, {options}) => {
    await options.canUseTool('mcp__notes__save_note', {text}, {});
    return [ok('done')];
  }});
  const first = h.mind.ask('one');
  while (!h.questions.length) await sleep(1);
  h.mind.answer(h.questions[0].id, 'always');
  await first;
  assert.deepEqual(h.always, ['mcp__notes__save_note']);
  await h.mind.ask('two');
  assert.equal(h.questions.length, 1, 'no second question');
});

test('tools on the always-allow list run without asking', async () => {
  let decision;
  const h = harness({script: async (text, {options}) => {
    decision = await options.canUseTool('WebSearch', {query: 'weather'}, {});
    return [ok('sunny')];
  }});
  await h.mind.ask('weather?');
  assert.equal(decision.behavior, 'allow');
  assert.equal(h.questions.length, 0);
});

test('an unanswered question is a no after the timeout', async () => {
  let decision;
  const h = harness({confirmTimeoutMs: 20, script: async (text, {options}) => {
    decision = await options.canUseTool('mcp__x__y', {}, {});
    return [ok('ok')];
  }});
  await h.mind.ask('go');
  assert.equal(decision.behavior, 'deny');
  assert.match(decision.message, /didn't answer in time/);
  assert.equal(h.settled.length, 1, 'the question was taken down');
  assert.equal(h.mind.answer(h.questions[0].id, 'allow'), false, 'too late to answer');
});

test('shutting down says no to open questions', async () => {
  let decision;
  const h = harness({script: async (text, {options}) => {
    decision = await options.canUseTool('mcp__x__y', {}, {});
    return [ok('ok')];
  }});
  const answered = h.mind.ask('go');
  while (!h.questions.length) await sleep(1);
  h.mind.shutdown();
  await answered;
  assert.equal(decision.behavior, 'deny');
});

test('engine errors become plain sentences that fit the brain', async () => {
  const h = harness({brain: 'claude-code', script: () => [
    {type: 'assistant', error: 'authentication_failed', message: {content: []}},
    ok('API Error: 401', {is_error: true}),
  ]});
  await h.mind.ask('hi');
  assert.equal(h.said[0].kind, 'problem');
  assert.equal(h.said[0].text, explain('auth', 'claude-code'));
  assert.match(h.said[0].text, /\/login/);
});

test('a plan limit, a missing model and too many steps each get their own words', async () => {
  const cases = [
    [ok('x', {is_error: true, api_error_status: 429}), 'limit'],
    [ok('x', {is_error: true, api_error_status: 404}), 'model'],
    [{type: 'result', subtype: 'error_max_turns', is_error: true}, 'steps'],
  ];
  for (const [result, kind] of cases) {
    const h = harness({script: () => [result]});
    await h.mind.ask('hi');
    assert.equal(h.said[0].text.split(' (')[0], explain(kind, 'claude-code', 'claude-opus-5-5').split(' (')[0], kind);
  }
});

test('a rejected request starts a fresh chat', async () => {
  let n = 0;
  const h = harness({script: () => [n++ === 1 ? ok('x', {is_error: true, api_error_status: 400}) : ok('fine')]});
  await h.mind.ask('one');
  await h.mind.ask('two');
  assert.equal(h.said[1].text, explain('muddled'));
  await h.mind.ask('three');
  assert.equal(h.built.at(-1).resume, undefined);
});

test('no brain chosen yet: the cat says how to choose one', async () => {
  const h = harness({brain: '', buildOptions: async () => {
    throw Object.assign(new Error('no brain'), {kind: 'choose'});
  }});
  await h.mind.ask('hi');
  assert.equal(h.engine.starts.length, 0);
  assert.equal(h.said[0].text, explain('choose'));
  assert.match(h.said[0].text, /npm run brain/);
});

test('no key: the cat says how to add one and never starts the engine', async () => {
  const h = harness({brain: 'api-key', buildOptions: async () => {
    throw Object.assign(new Error('no key'), {kind: 'no-key'});
  }});
  await h.mind.ask('hi');
  assert.equal(h.engine.starts.length, 0);
  assert.equal(h.said[0].text, explain('no-key', 'api-key'));
});

test('if the engine dies mid-answer, the cat says so and starts afresh next time', async () => {
  let n = 0;
  const h = harness({script: () => {
    if (n++ === 0)
      throw new Error('crash');
    return [ok('back')];
  }});
  await h.mind.ask('one');
  assert.equal(h.said[0].text, explain('engine'));
  await h.mind.ask('two');
  assert.equal(h.said[1].text, 'back');
  assert.equal(h.engine.starts.length, 2);
});

test('starting a new chat mid-answer stays quiet', async () => {
  const h = harness({script: async () => {
    await sleep(40);
    return [ok('late')];
  }});
  const answered = h.mind.ask('one');
  await sleep(5);
  h.mind.reset();
  await answered;
  assert.deepEqual(h.said, []);
});

test('the budget counts only new cost in a session, and stops the asking when spent', async () => {
  const budget = new Budget({limitUsd: 0.025});
  const totals = [0.01, 0.03];
  const h = harness({budget, script: () => [ok('paid', {total_cost_usd: totals.shift()})]});
  await h.mind.ask('one');
  await h.mind.ask('two');
  assert.ok(Math.abs(budget.spentToday(new Date('2026-10-21T10:00:00')) - 0.03) < 1e-9);
  await h.mind.ask('three');
  assert.equal(h.engine.received.length, 2, 'the third question never reached the engine');
  assert.equal(h.said.at(-1).text, explain('budget'));
});

test('problemKind reads results the way the engine reports them', () => {
  assert.equal(problemKind(ok('fine')), null);
  assert.equal(problemKind({subtype: 'error_max_budget_usd'}), 'budget');
  assert.equal(problemKind({subtype: 'error_during_execution', assistantError: 'overloaded'}), 'busy');
  assert.equal(problemKind({subtype: 'success', is_error: true, api_error_status: 529}), 'busy');
  assert.equal(problemKind({subtype: 'success', is_error: true}), 'unknown');
});
