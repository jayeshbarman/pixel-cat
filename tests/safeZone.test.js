import test from 'node:test';
import assert from 'node:assert/strict';
import {isSafe, segmentHitsAvoid, pickSafePoint, nudgeToSafe}
  from '../pixel-cat@jayesh/core/safeZone.js';

const WA = {x: 0, y: 0, width: 1000, height: 800};
const TEXTBOX = {x: 200, y: 200, width: 400, height: 300};   // a "text area"

// deterministic rng for reproducible sampling
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('a point inside an avoid rect is unsafe, outside is safe', () => {
  assert.equal(isSafe({x: 400, y: 350}, [TEXTBOX], 0), false);
  assert.equal(isSafe({x: 900, y: 700}, [TEXTBOX], 0), true);
});

test('avoid rects are inflated by the cat half-size', () => {
  // 20px outside the rect edge, but a 32px-half cat would overlap it
  assert.equal(isSafe({x: 180, y: 350}, [TEXTBOX], 0), true);
  assert.equal(isSafe({x: 180, y: 350}, [TEXTBOX], 32), false);
});

test('empty avoid list means everything is safe', () => {
  assert.equal(isSafe({x: 400, y: 350}, [], 32), true);
});

test('a path crossing a text area is detected', () => {
  assert.equal(segmentHitsAvoid({x: 50, y: 350}, {x: 950, y: 350}, [TEXTBOX], 0), true);
  assert.equal(segmentHitsAvoid({x: 50, y: 750}, {x: 950, y: 750}, [TEXTBOX], 0), false);
});

test('a path that merely passes near a text area hits it once inflated', () => {
  const a = {x: 50, y: 180};
  const b = {x: 950, y: 180};
  assert.equal(segmentHitsAvoid(a, b, [TEXTBOX], 0), false);
  assert.equal(segmentHitsAvoid(a, b, [TEXTBOX], 32), true);
});

test('pickSafePoint returns a point inside the work area and outside avoid rects', () => {
  const rand = seeded(7);
  for (let i = 0; i < 50; i++) {
    const p = pickSafePoint(rand, WA, [TEXTBOX], 32);
    assert.ok(p, 'found a point');
    assert.ok(p.x >= 32 && p.x <= 968 && p.y >= 32 && p.y <= 768, 'inside work area');
    assert.equal(isSafe(p, [TEXTBOX], 32), true, 'outside the text area');
  }
});

test('pickSafePoint gives up (null) when everything is covered', () => {
  const rand = seeded(3);
  const wholeScreen = {x: 0, y: 0, width: 1000, height: 800};
  assert.equal(pickSafePoint(rand, WA, [wholeScreen], 32), null);
});

test('nudgeToSafe moves an unsafe point just outside the text area', () => {
  const p = nudgeToSafe({x: 400, y: 350}, WA, [TEXTBOX], 32);
  assert.ok(p, 'found somewhere safe');
  assert.equal(isSafe(p, [TEXTBOX], 32), true);
  assert.ok(Math.hypot(p.x - 400, p.y - 350) <= 400, 'stayed reasonably close');
});

test('nudgeToSafe leaves an already-safe point untouched', () => {
  const p = nudgeToSafe({x: 900, y: 700}, WA, [TEXTBOX], 32);
  assert.deepEqual(p, {x: 900, y: 700});
});

test('nudgeToSafe returns null when there is nowhere safe at all', () => {
  const wholeScreen = {x: 0, y: 0, width: 1000, height: 800};
  assert.equal(nudgeToSafe({x: 400, y: 350}, WA, [wholeScreen], 32), null);
});
