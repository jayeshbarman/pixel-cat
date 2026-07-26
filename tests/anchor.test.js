import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTypingAnchor, AHEAD_GAP, REANCHOR_GAP, HOVER}
  from '../pixel-cat@jayesh/core/anchor.js';

const WA = {x: 0, y: 0, width: 1920, height: 1040};
const WIN = {x: 100, y: 100, width: 800, height: 600};

function caret(x, y, height = 20, win = WIN) {
  return {x, y, height, win};
}

test('first anchor sits ahead of the caret, seated on the line', () => {
  const a = chooseTypingAnchor(null, caret(200, 300), WA);
  assert.equal(a.x, 200 + AHEAD_GAP);
  assert.equal(a.y, 320, 'line top + line height');
  assert.equal(a.hover, false);
});

test('anchor stays planted while the caret types toward it', () => {
  const a = chooseTypingAnchor(null, caret(200, 300), WA);
  const b = chooseTypingAnchor(a, caret(210, 300), WA);
  assert.equal(b, a, 'identical object — cat does not move');
  const c = chooseTypingAnchor(a, caret(241, 300), WA);
  assert.equal(c, a, 'still >48px away — stays');
});

test('anchor hops ahead when the words catch up', () => {
  const a = chooseTypingAnchor(null, caret(200, 300), WA);
  const b = chooseTypingAnchor(a, caret(250, 300), WA);   // within REANCHOR_GAP
  assert.notEqual(b, a);
  assert.equal(b.x, 250 + AHEAD_GAP, 'hops another gap ahead');
});

test('a new line gets a fresh anchor', () => {
  const a = chooseTypingAnchor(null, caret(200, 300), WA);
  const b = chooseTypingAnchor(a, caret(150, 324), WA);   // next line down
  assert.notEqual(b, a);
  assert.equal(b.x, 150 + AHEAD_GAP);
  assert.equal(b.y, 344);
});

test('near the window right edge the anchor hovers above the line', () => {
  const a = chooseTypingAnchor(null, caret(850, 300), WA);   // win right edge at 900
  assert.equal(a.hover, true);
  assert.equal(a.x, 850);
  assert.equal(a.y, 300 - HOVER);
});

test('hover anchor also stays planted for nearby caret moves', () => {
  const a = chooseTypingAnchor(null, caret(850, 300), WA);
  const b = chooseTypingAnchor(a, caret(880, 300), WA);
  assert.equal(b, a, 'within the re-anchor gap — stays');
  const c = chooseTypingAnchor(a, caret(850 + REANCHOR_GAP + 1, 300), WA);
  assert.notEqual(c, a, 'beyond the gap — re-anchors');
});

test('anchors are clamped into the work area', () => {
  const a = chooseTypingAnchor(null, caret(10, 2, 20, {x: 0, y: 0, width: 1920, height: 1040}), WA);
  assert.ok(a.y >= 32, 'never above the work area top');
  assert.ok(a.x >= 32, 'never left of the work area');
});
