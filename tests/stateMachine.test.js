import test from 'node:test';
import assert from 'node:assert/strict';
import {createCat, tick, CATCH_RADIUS} from '../pixel-cat@jayesh/core/stateMachine.js';

export function baseInputs(over = {}) {
  return {
    cursor: {x: 500, y: 500},
    caret: null,
    typing: false,
    screen: {width: 1000, height: 1000},
    ...over,
  };
}

function distTo(cat, p) {
  return Math.hypot(p.x - cat.x, p.y - cat.y);
}

test('cat starts sitting at screen center', () => {
  const cat = createCat(1000, 1000);
  assert.equal(cat.x, 500);
  assert.equal(cat.y, 500);
  assert.equal(cat.state, 'sit');
});

test('cat is startled, then runs toward a moving cursor and catches it', () => {
  const cat = createCat(1000, 1000);
  tick(cat, baseInputs());                       // baseline tick, no movement yet
  const far = baseInputs({cursor: {x: 900, y: 500}});
  tick(cat, far);
  assert.equal(cat.state, 'alert');              // one startled frame first
  tick(cat, far);
  assert.equal(cat.state, 'E');                  // then runs east
  const xBefore = cat.x;
  tick(cat, far);
  assert.ok(cat.x > xBefore, 'moves toward cursor');
  for (let i = 0; i < 40; i++) tick(cat, far);
  assert.ok(distTo(cat, far.cursor) <= CATCH_RADIUS, 'caught the cursor');
  assert.equal(cat.state, 'sit');                // sits once caught
});

test('cat does not chase before the cursor ever moves', () => {
  const cat = createCat(1000, 1000);
  for (let i = 0; i < 10; i++) tick(cat, baseInputs({cursor: {x: 900, y: 900}}));
  assert.equal(cat.x, 500, 'stays put — cursor never moved between ticks');
});
