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

import {TYPING_TIMEOUT} from '../pixel-cat@jayesh/core/stateMachine.js';

test('typing pulls the cat to the caret, where it paw-taps, then sits', () => {
  const cat = createCat(1000, 1000);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.ok(Math.hypot(100 - cat.x, 100 - cat.y) <= CATCH_RADIUS, 'reached the caret');
  assert.equal(cat.state, 'pawTap');
  const quiet = baseInputs();
  for (let i = 0; i < TYPING_TIMEOUT + 1; i++) tick(cat, quiet);
  assert.equal(cat.state, 'sit', 'settles down 2 s after the last keystroke');
});

test('last input wins: mouse movement after typing resumes the chase', () => {
  const cat = createCat(1000, 1000);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  const mouse = baseInputs({cursor: {x: 800, y: 800}});
  tick(cat, mouse);
  assert.equal(cat.state, 'alert', 'startled by the mouse even mid-typing-cooldown');
  tick(cat, mouse);
  assert.equal(cat.state, 'SE', 'chases the mouse');
});

test('last input wins: typing during a chase redirects the cat', () => {
  const cat = createCat(1000, 1000);
  tick(cat, baseInputs());
  const mouse = baseInputs({cursor: {x: 900, y: 500}});
  for (let i = 0; i < 5; i++) tick(cat, mouse);
  assert.equal(cat.state, 'E');
  const typing = baseInputs({cursor: {x: 900, y: 500}, typing: true, caret: {x: 100, y: 900}});
  for (let i = 0; i < 2; i++) tick(cat, typing);
  assert.equal(cat.state, 'SW', 'now heads for the caret instead');
});

import {SCRATCH_START, YAWN_START, SLEEP_START, WANDER_MIN_IDLE}
  from '../pixel-cat@jayesh/core/stateMachine.js';

test('idle cat scratches, yawns, then sleeps', () => {
  const cat = createCat(1000, 1000);
  const still = baseInputs();
  for (let i = 0; i <= SCRATCH_START; i++) tick(cat, still);
  assert.equal(cat.state, 'scratch');
  while (cat.idleTicks <= YAWN_START) tick(cat, still);
  assert.equal(cat.state, 'yawn');
  while (cat.idleTicks <= SLEEP_START) tick(cat, still);
  assert.equal(cat.state, 'sleep');
});

test('a sleeping cat wakes when the cursor moves', () => {
  const cat = createCat(1000, 1000);
  const still = baseInputs();
  while (cat.idleTicks <= SLEEP_START) tick(cat, still);
  assert.equal(cat.state, 'sleep');
  tick(cat, baseInputs({cursor: {x: 900, y: 500}}));
  assert.equal(cat.state, 'alert');
});

test('a long-idle cat eventually wanders somewhere on screen, then sits', () => {
  const cat = createCat(1000, 1000);
  const still = baseInputs();
  let wandered = false;
  for (let i = 0; i < WANDER_MIN_IDLE + 5000; i++) {
    tick(cat, still);
    if (cat.wanderTarget) { wandered = true; break; }
  }
  assert.ok(wandered, 'picked a wander target');
  const target = {...cat.wanderTarget};
  assert.ok(target.x >= 32 && target.x <= 968 && target.y >= 32 && target.y <= 968,
    'target is on screen');
  for (let i = 0; i < 200 && cat.wanderTarget; i++) tick(cat, still);
  assert.equal(cat.wanderTarget, null, 'arrived');
  assert.equal(cat.state, 'sit');
});

test('typing cat settles exactly on the caret target, not just nearby', () => {
  const cat = createCat(1000, 1000);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  assert.equal(Math.round(cat.x), 100, 'x lands exactly on the target');
  assert.equal(Math.round(cat.y), 100, 'y lands exactly on the target');
});
