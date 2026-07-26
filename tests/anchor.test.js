import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTypingAnchor, nextAnchor, AHEAD_GAP, REANCHOR_GAP, HOVER}
  from '../pixel-cat@jayesh/core/anchor.js';
import {createCat, tick} from '../pixel-cat@jayesh/core/stateMachine.js';

const WA = {x: 0, y: 0, width: 1920, height: 1040};
const WIN = {x: 100, y: 100, width: 800, height: 600};

function caret(x, y, height = 20, win = WIN) {
  return {x, y, height, win};
}

test('first anchor sits ahead of the caret, top edge level with the line', () => {
  const a = chooseTypingAnchor(null, caret(200, 300), WA);
  assert.equal(a.x, 200 + AHEAD_GAP);
  assert.equal(a.y, 332, 'line top + half the cat: never covers the line above');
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
  assert.equal(b.y, 356);
});

test('mid-text edits hover above the caret instead of sitting on words ahead', () => {
  const a = chooseTypingAnchor(null, {x: 400, y: 300, height: 20, eob: false, win: WIN}, WA);
  assert.equal(a.hover, true, 'text ahead is not blank — do not sit on it');
  assert.equal(a.x, 400);
  assert.equal(a.y, 300 - HOVER);
});

test('nextAnchor lifecycle: create on keystroke, keep while alive, drop at end', () => {
  const c = caret(200, 300);
  const a = nextAnchor(null, true, c, false, WA);
  assert.ok(a, 'created on the first keystroke');
  assert.equal(nextAnchor(a, false, c, true, WA), a, 'kept during a pause');
  assert.equal(nextAnchor(a, false, c, false, WA), null, 'dropped when the session ends');
  assert.equal(nextAnchor(null, true, null, false, WA), null, 'no caret info, no anchor');
});

test('anchor + tick composed: cat plants, stays while words approach, hops ahead', () => {
  const wa = {x: 0, y: 0, width: 1000, height: 1000};
  const win = {x: 0, y: 0, width: 1000, height: 1000};
  const cat = createCat(wa);
  tick(cat, {cursor: {x: 500, y: 500}, caret: null, typing: false, screen: wa});
  let anchor = null;
  const first = chooseTypingAnchor(null, {x: 200, y: 300, height: 20, eob: true, win}, wa);
  let hopped = false;
  let caretX = 200;
  for (let i = 0; i < 80; i++) {
    anchor = chooseTypingAnchor(anchor, {x: caretX, y: 300, height: 20, eob: true, win}, wa);
    if (anchor.x !== first.x) hopped = true;
    tick(cat, {cursor: {x: 500, y: 500}, caret: anchor, typing: true, screen: wa});
    caretX += 4;                       // words march toward the cat
  }
  // keep typing in place so the cat catches up with the latest hop
  for (let i = 0; i < 10; i++) {
    anchor = chooseTypingAnchor(anchor, {x: caretX, y: 300, height: 20, eob: true, win}, wa);
    tick(cat, {cursor: {x: 500, y: 500}, caret: anchor, typing: true, screen: wa});
  }
  assert.ok(hopped, 'anchor hopped ahead when the words caught up');
  assert.equal(cat.state, 'pawTap', 'cat is planted and typing along');
  assert.equal(cat.x, anchor.x, 'cat sits exactly on the current anchor');
  assert.ok(anchor.x > caretX, 'still ahead of the words');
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
