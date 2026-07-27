import test from 'node:test';
import assert from 'node:assert/strict';
import {updateVelocity, leadTarget, boltTarget, LEAD_DIST, BOLT_DIST}
  from '../pixel-cat@jayesh/core/modes.js';
import {isSafe} from '../pixel-cat@jayesh/core/safeZone.js';

const WA = {x: 0, y: 0, width: 1000, height: 800};
const HALF = 32;
const noJitter = () => 0.5;   // rand() == 0.5 -> zero angular jitter

function cat(x, y) {
  return {x, y, vel: {x: 0, y: 0}, leadDir: null};
}

test('lead point sits ahead of the cursor along its direction of travel', () => {
  const c = cat(500, 400);
  let cursor = {x: 300, y: 400};
  for (let i = 0; i < 10; i++) {        // pointer moving steadily east
    cursor = {x: cursor.x + 10, y: 400};
    updateVelocity(c, cursor, true);
  }
  const t = leadTarget(c, cursor, WA, [], HALF);
  assert.ok(t.x > cursor.x, 'ahead of the pointer, not behind it');
  assert.ok(Math.abs(t.x - (cursor.x + LEAD_DIST)) < 20, 'about a lead-distance ahead');
  assert.ok(Math.abs(t.y - cursor.y) < 20, 'roughly level with it');
});

test('lead direction persists when the pointer stops moving', () => {
  const c = cat(500, 400);
  let cursor = {x: 300, y: 400};
  for (let i = 0; i < 10; i++) {
    cursor = {x: cursor.x + 10, y: 400};
    updateVelocity(c, cursor, true);
  }
  const moving = leadTarget(c, cursor, WA, [], HALF);
  for (let i = 0; i < 30; i++) updateVelocity(c, cursor, false);   // pointer still
  const stopped = leadTarget(c, cursor, WA, [], HALF);
  assert.ok(Math.abs(stopped.x - moving.x) < 1, 'keeps facing the same way');
});

test('lead point is pushed off text areas', () => {
  const textbox = {x: 400, y: 300, width: 400, height: 200};
  const c = cat(300, 400);
  let cursor = {x: 250, y: 400};
  for (let i = 0; i < 10; i++) {
    cursor = {x: cursor.x + 10, y: 400};
    updateVelocity(c, cursor, true);
  }
  const t = leadTarget(c, cursor, WA, [textbox], HALF);
  assert.equal(isSafe(t, [textbox], HALF), true, 'never leads onto the text');
});

test('bolting increases the distance from the pointer', () => {
  const c = cat(500, 400);
  const cursor = {x: 460, y: 400};                 // pointer has come close
  const t = boltTarget(c, cursor, WA, [], HALF, noJitter);
  const before = Math.hypot(c.x - cursor.x, c.y - cursor.y);
  const after = Math.hypot(t.x - cursor.x, t.y - cursor.y);
  assert.ok(after > before + 100, `runs away (${before} -> ${after})`);
  assert.ok(t.x > c.x, 'away from the pointer, which is to the west');
});

test('bolt target stays inside the work area', () => {
  for (const [cx, cy, px, py] of [[40, 40, 90, 90], [960, 760, 900, 700], [500, 40, 500, 90]]) {
    const t = boltTarget(cat(cx, cy), {x: px, y: py}, WA, [], HALF, noJitter);
    assert.ok(t.x >= HALF && t.x <= 1000 - HALF, `x in area (${t.x})`);
    assert.ok(t.y >= HALF && t.y <= 800 - HALF, `y in area (${t.y})`);
  }
});

test('a cornered cat slides along the wall instead of running into it', () => {
  const c = cat(HALF, 400);                        // pinned against the west wall
  const cursor = {x: HALF + 40, y: 400};           // pointer closing from the east
  const t = boltTarget(c, cursor, WA, [], HALF, noJitter);
  assert.ok(Math.abs(t.y - c.y) > BOLT_DIST / 2, 'escapes vertically along the wall');
  assert.ok(t.x <= HALF + 40, 'stays hugging the wall rather than charging the pointer');
});

test('bolt destination avoids text areas', () => {
  const textbox = {x: 550, y: 300, width: 400, height: 200};
  const c = cat(500, 400);
  const cursor = {x: 460, y: 400};                 // pushes the cat east, into the text
  const t = boltTarget(c, cursor, WA, [textbox], HALF, noJitter);
  assert.equal(isSafe(t, [textbox], HALF), true, 'lands somewhere writable-free');
});
