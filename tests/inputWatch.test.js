import test from 'node:test';
import assert from 'node:assert/strict';
import {InputWatch} from '../pixel-cat@jayesh/core/inputWatch.js';

test('while not holding the cursor, nothing counts as user input', () => {
  const w = new InputWatch();
  assert.equal(w.consume({x: 10, y: 10}), false);
  assert.equal(w.consume({x: 900, y: 700}), false, 'not our business');
});

test('the cursor sitting where we put it is the cat, not the human', () => {
  const w = new InputWatch();
  w.commanded({x: 400, y: 300});
  assert.equal(w.consume({x: 400, y: 300}), false);
  assert.equal(w.consume({x: 402, y: 301}), false, 'a pixel of slop is fine');
});

test('the cursor somewhere we did not put it means a hand moved it', () => {
  const w = new InputWatch();
  w.commanded({x: 400, y: 300});
  assert.equal(w.consume({x: 900, y: 700}), true);
});

// The bug this module exists for: during the cat's approach and rest phases it
// holds the cursor without moving it. If the watch is switched off then, a user
// nudging the mouse goes unnoticed and the cat snatches the cursor back.
test('while resting beside the cursor, any movement is still caught', () => {
  const w = new InputWatch();
  w.expect({x: 500, y: 500});
  assert.equal(w.consume({x: 500, y: 500}), false, 'untouched');
  assert.equal(w.consume({x: 560, y: 480}), true, 'the human nudged it');
});

test('a key press or button counts even when the cursor has not moved', () => {
  const w = new InputWatch();
  w.commanded({x: 400, y: 300});
  w.noteEvent();
  assert.equal(w.consume({x: 400, y: 300}), true);
});

test('detection is edge-triggered and stops watching afterwards', () => {
  const w = new InputWatch();
  w.commanded({x: 400, y: 300});
  assert.equal(w.consume({x: 900, y: 700}), true);
  assert.equal(w.watching, false, 'hands off after the human takes over');
  assert.equal(w.consume({x: 950, y: 720}), false, 'no repeat reports');
});

test('release stops the watch without reporting anything', () => {
  const w = new InputWatch();
  w.commanded({x: 400, y: 300});
  w.release();
  assert.equal(w.watching, false);
  assert.equal(w.consume({x: 10, y: 10}), false);
});
