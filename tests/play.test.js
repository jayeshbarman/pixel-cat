import test from 'node:test';
import assert from 'node:assert/strict';
import {startPlay, stopPlay, stepPlay, POUNCE_TICKS, PAW_TICKS, REST_EVERY}
  from '../pixel-cat@jayesh/core/play.js';
import {isSafe} from '../pixel-cat@jayesh/core/safeZone.js';

const WA = {x: 0, y: 0, width: 1000, height: 800};
const HALF = 32;

function seeded(seed = 5) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCat(x, y) {
  const cat = {x, y, half: HALF, rng: 11};
  startPlay(cat);
  return cat;
}

function ctx(cursor, avoid = []) {
  return {cursor, workArea: WA, avoid, half: HALF, rand: seeded()};
}

// Walk the cat toward whatever the planner asked for, like the real tick does.
function walk(cat, target, step = 16) {
  if (!target) return;
  const dx = target.x - cat.x;
  const dy = target.y - cat.y;
  const d = Math.hypot(dx, dy);
  if (d <= step) { cat.x = target.x; cat.y = target.y; return; }
  cat.x += (dx / d) * step;
  cat.y += (dy / d) * step;
}

test('the cat walks to the cursor first and does not touch it on the way', () => {
  const cat = makeCat(100, 100);
  const cursor = {x: 600, y: 500};
  assert.equal(cat.playPhase, 'approach');
  for (let i = 0; i < 60 && cat.playPhase === 'approach'; i++) {
    const out = stepPlay(cat, ctx(cursor));
    assert.equal(out.pointer, null, 'cursor untouched while approaching');
    walk(cat, out.target);
  }
  assert.equal(cat.playPhase, 'pounce', 'reached the cursor and pounced');
});

test('the pounce lasts a few ticks, then the cat picks somewhere to take it', () => {
  const cat = makeCat(600, 500);
  const cursor = {x: 600, y: 500};
  stepPlay(cat, ctx(cursor));                       // approach -> pounce
  assert.equal(cat.playPhase, 'pounce');
  let out;
  for (let i = 0; i <= POUNCE_TICKS; i++) out = stepPlay(cat, ctx(cursor));
  assert.equal(cat.playPhase, 'carry');
  assert.ok(cat.playTarget, 'chose a destination');
  assert.equal(isSafe(cat.playTarget, [], HALF), true);
  assert.ok(out.anim === null || typeof out.anim === 'string');
});

test('while carrying, the cursor is dragged along at the cat\'s paws', () => {
  const cat = makeCat(600, 500);
  const cursor = {x: 600, y: 500};
  stepPlay(cat, ctx(cursor));
  for (let i = 0; i <= POUNCE_TICKS; i++) stepPlay(cat, ctx(cursor));
  assert.equal(cat.playPhase, 'carry');
  for (let i = 0; i < 5; i++) {
    const out = stepPlay(cat, ctx(cursor));
    assert.ok(out.pointer, 'cursor is being moved');
    assert.ok(Math.hypot(out.pointer.x - cat.x, out.pointer.y - cat.y) < 60,
      'cursor stays at the cat');
    walk(cat, out.target);
  }
});

test('arriving at the destination starts pawing at the cursor in place', () => {
  const cat = makeCat(600, 500);
  const cursor = {x: 600, y: 500};
  stepPlay(cat, ctx(cursor));
  for (let i = 0; i <= POUNCE_TICKS; i++) stepPlay(cat, ctx(cursor));
  for (let i = 0; i < 200 && cat.playPhase === 'carry'; i++) {
    const out = stepPlay(cat, ctx(cursor));
    walk(cat, out.target);
  }
  assert.equal(cat.playPhase, 'paw', 'settled in to play with it');
  const where = {x: cat.x, y: cat.y};
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    const out = stepPlay(cat, ctx(cursor));
    assert.equal(out.target, null, 'stays put while pawing');
    assert.ok(out.pointer, 'keeps nudging the cursor');
    seen.add(`${Math.round(out.pointer.x)},${Math.round(out.pointer.y)}`);
  }
  assert.ok(seen.size > 3, 'the cursor actually moves around (idle timer stays reset)');
  assert.equal(cat.x, where.x, 'cat itself did not wander off');
});

test('every few rounds the cat rests, still twitching the cursor now and then', () => {
  const cat = makeCat(600, 500);
  const cursor = {x: 600, y: 500};
  stepPlay(cat, ctx(cursor));
  let rested = false;
  let nudgesWhileResting = 0;
  for (let i = 0; i < 4000 && !rested; i++) {
    const out = stepPlay(cat, ctx(cursor));
    walk(cat, out.target);
    if (cat.playPhase === 'rest') {
      rested = true;
      for (let j = 0; j < 200; j++) {
        const r = stepPlay(cat, ctx(cursor));
        if (r.pointer) nudgesWhileResting++;
        if (cat.playPhase !== 'rest') break;
      }
    }
  }
  assert.ok(rested, `takes a rest every ${REST_EVERY} rounds`);
  assert.ok(nudgesWhileResting > 0, 'twitches the cursor during the nap');
});

test('play is cancelled when there is nowhere safe to take the cursor', () => {
  const cat = makeCat(600, 500);
  const cursor = {x: 600, y: 500};
  const everywhere = [{x: 0, y: 0, width: 1000, height: 800}];
  stepPlay(cat, ctx(cursor, everywhere));
  let out;
  for (let i = 0; i <= POUNCE_TICKS + 1; i++) out = stepPlay(cat, ctx(cursor, everywhere));
  assert.equal(out.done, true, 'refuses to play rather than drag the cursor onto text');
});

test('the dragged cursor never lands on a text area', () => {
  const textbox = {x: 300, y: 200, width: 400, height: 400};
  const cat = makeCat(100, 700);
  const cursor = {x: 100, y: 700};
  stepPlay(cat, ctx(cursor, [textbox]));
  for (let i = 0; i < 1500; i++) {
    const out = stepPlay(cat, ctx(cursor, [textbox]));
    if (out.done) break;
    if (out.pointer)
      assert.equal(isSafe(out.pointer, [textbox], 0), true,
        `cursor on text at tick ${i}: ${JSON.stringify(out.pointer)}`);
    walk(cat, out.target);
  }
});

test('stopPlay clears the play state so the cat returns to normal life', () => {
  const cat = makeCat(600, 500);
  stepPlay(cat, ctx({x: 600, y: 500}));
  stopPlay(cat);
  assert.equal(cat.playPhase, null);
  assert.equal(cat.playTarget, null);
});
