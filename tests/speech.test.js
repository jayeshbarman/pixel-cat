import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSpeech, say, awaitReply, waiting, stepSpeech, showTicks, placeBubble,
  MIN_SHOW_MS, MAX_SHOW_MS, DOTS, DOT_TICKS, GAP,
} from '../pixel-cat@jayesh/core/speech.js';

const TICK = 100;
const WA = {x: 0, y: 30, width: 1000, height: 700};

test('short lines stay up for the minimum time, long ones are capped', () => {
  assert.equal(showTicks('ok', TICK), Math.ceil((MIN_SHOW_MS + 2 * 60) / TICK));
  assert.equal(showTicks('x'.repeat(5000), TICK), MAX_SHOW_MS / TICK);
});

test('a line is shown for its whole time, then the bubble goes away', () => {
  const s = createSpeech();
  say(s, 'Mrrp! Hello.', 'reply', TICK);
  const n = showTicks('Mrrp! Hello.', TICK);
  for (let i = 0; i < n; i++)
    assert.deepEqual(stepSpeech(s), {text: 'Mrrp! Hello.', kind: 'reply'}, `tick ${i}`);
  assert.equal(stepSpeech(s), null);
});

test('while the agent thinks, animated dots show', () => {
  const s = createSpeech();
  const seen = [];
  for (let i = 0; i < DOT_TICKS * DOTS.length; i++) {
    const line = stepSpeech(s, {thinking: true});
    assert.equal(line.kind, 'thinking');
    seen.push(line.text);
  }
  assert.deepEqual([...new Set(seen)], DOTS, 'every dot frame appears, in order');
  assert.equal(stepSpeech(s, {thinking: false}), null, 'dots stop with the thinking');
});

test('an answer replaces the dots at once', () => {
  const s = createSpeech();
  stepSpeech(s, {thinking: true});
  say(s, 'Done.', 'reply', TICK);
  assert.deepEqual(stepSpeech(s, {thinking: true}), {text: 'Done.', kind: 'reply'});
});

test('asking shows the dots before the agent reports anything, but not forever', () => {
  const s = createSpeech();
  awaitReply(s, 3);
  assert.ok(waiting(s));
  assert.equal(stepSpeech(s).kind, 'thinking');
  assert.equal(stepSpeech(s).kind, 'thinking');
  assert.equal(stepSpeech(s).kind, 'thinking');
  assert.equal(stepSpeech(s), null, 'no answer and no thinking: give up on the dots');
  assert.ok(!waiting(s));
});

test('an answer ends the wait', () => {
  const s = createSpeech();
  awaitReply(s, 50);
  say(s, 'Here.', 'reply', TICK);
  assert.ok(!waiting(s));
});

test('pausing hides the bubble but keeps the rest of its time', () => {
  const s = createSpeech();
  say(s, 'hi', 'reply', TICK);
  const n = showTicks('hi', TICK);
  stepSpeech(s);                                     // 1 tick shown
  for (let i = 0; i < 30; i++)
    assert.equal(stepSpeech(s, {paused: true}), null);
  let shown = 0;
  while (stepSpeech(s)) shown++;
  assert.equal(shown, n - 1, 'the remaining time is used once unpaused');
});

test('the bubble sits centred above the cat', () => {
  const cat = {x: 500, y: 400, half: 32};
  const p = placeBubble(cat, {width: 200, height: 40}, WA);
  assert.equal(p.x, 400);
  assert.equal(p.y, 400 - 32 - GAP - 40);
  assert.equal(p.below, false);
});

test('near the top of the work area the bubble goes below the cat', () => {
  const cat = {x: 500, y: 60, half: 32};
  const p = placeBubble(cat, {width: 200, height: 40}, WA);
  assert.equal(p.below, true);
  assert.equal(p.y, 60 + 32 + GAP);
});

test('the bubble never leaves the work area sideways', () => {
  const left = placeBubble({x: 10, y: 400, half: 32}, {width: 300, height: 40}, WA);
  assert.equal(left.x, WA.x);
  const right = placeBubble({x: 995, y: 400, half: 32}, {width: 300, height: 40}, WA);
  assert.equal(right.x, WA.x + WA.width - 300);
});

test('a bubble that fits neither above nor below still stays on screen', () => {
  const tiny = {x: 0, y: 0, width: 400, height: 120};
  const p = placeBubble({x: 200, y: 60, half: 32}, {width: 300, height: 100}, tiny);
  assert.ok(p.y >= tiny.y && p.y + 100 <= tiny.y + tiny.height);
});

test('a question shows ahead of anything else, with its id', async () => {
  const {addQuestion, settleQuestion, openQuestion} = await import('../pixel-cat@jayesh/core/speech.js');
  const s = createSpeech();
  say(s, 'an answer', 'reply', TICK);
  addQuestion(s, 'q1', 'Use notes → save_note?');
  addQuestion(s, 'q1', 'duplicate ignored');
  addQuestion(s, 'q2', 'Open example.com?');
  assert.deepEqual(stepSpeech(s, {thinking: true}),
    {text: 'Use notes → save_note?', kind: 'confirm', id: 'q1'});
  settleQuestion(s, 'q1');
  assert.equal(openQuestion(s).id, 'q2', 'the next question waits its turn');
  settleQuestion(s, 'q2');
  assert.equal(openQuestion(s), null);
  assert.deepEqual(stepSpeech(s), {text: 'an answer', kind: 'reply'},
    'the answer kept its time while the questions were up');
});

test('a question steps aside while the human types', async () => {
  const {addQuestion} = await import('../pixel-cat@jayesh/core/speech.js');
  const s = createSpeech();
  addQuestion(s, 'q', 'Allow?');
  assert.equal(stepSpeech(s, {paused: true}), null);
  assert.equal(stepSpeech(s).kind, 'confirm');
});
