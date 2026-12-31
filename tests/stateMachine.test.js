import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCat, tick, summonTo, napNow, CATCH_RADIUS, TYPING_TIMEOUT,
  NAP_TIRED_TICKS, WANDER_MIN_IDLE,
} from '../pixel-cat@jayesh/core/stateMachine.js';

const WA = {x: 0, y: 0, width: 1000, height: 1000};

export function baseInputs(over = {}) {
  return {
    cursor: {x: 500, y: 500},
    caret: null,
    typing: false,
    screen: WA,
    ...over,
  };
}

function distTo(cat, p) {
  return Math.hypot(p.x - cat.x, p.y - cat.y);
}

test('cat starts sitting at the work-area center', () => {
  const cat = createCat(WA);
  assert.equal(cat.x, 500);
  assert.equal(cat.y, 500);
  assert.equal(cat.state, 'sit');
});

test('long-idle cat startles for several ticks, then chases and catches', () => {
  const cat = createCat(WA);
  for (let i = 0; i < 10; i++) tick(cat, baseInputs());   // idleTicks -> 10
  const far = baseInputs({cursor: {x: 900, y: 500}});
  for (let i = 0; i < 6; i++) {                            // min(10,7)-1 = 6 alert ticks
    tick(cat, far);
    assert.equal(cat.state, 'alert', `alert countdown tick ${i}`);
  }
  tick(cat, far);
  assert.equal(cat.state, 'E', 'dashes east after the startled pause');
  for (let i = 0; i < 40; i++) tick(cat, far);
  assert.ok(distTo(cat, far.cursor) <= CATCH_RADIUS, 'caught the cursor');
  assert.equal(cat.state, 'sit');
});

test('cat does not chase before the cursor ever moves', () => {
  const cat = createCat(WA);
  for (let i = 0; i < 10; i++) tick(cat, baseInputs({cursor: {x: 900, y: 900}}));
  assert.equal(cat.x, 500, 'stays put — cursor never moved between ticks');
});

test('typing sends the cat to the anchor where it lands exactly', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  assert.equal(Math.round(cat.x), 100, 'x lands exactly on the anchor');
  assert.equal(Math.round(cat.y), 100, 'y lands exactly on the anchor');
});

test('planted cat mimics typing: paws tap only on keystroke ticks', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  const pause = baseInputs({typing: false, caret: {x: 100, y: 100}});
  tick(cat, pause);
  assert.equal(cat.state, 'sit', 'paws up between keystrokes');
  assert.equal(Math.round(cat.x), 100, 'still planted');
  tick(cat, typing);
  assert.equal(cat.state, 'pawTap', 'taps again on the next keystroke');
  for (let i = 0; i <= TYPING_TIMEOUT; i++) tick(cat, pause);
  assert.equal(cat.typeCooldown, 0, 'session over');
  assert.equal(cat.state, 'sit');
});

test('last input wins: mouse movement after typing resumes the chase', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  const mouse = baseInputs({cursor: {x: 800, y: 800}});
  tick(cat, mouse);
  assert.equal(cat.state, 'alert', 'startled frame before the dash');
  tick(cat, mouse);
  assert.equal(cat.state, 'SE', 'chases the mouse');
});

test('last input wins: typing during a chase redirects the cat', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const mouse = baseInputs({cursor: {x: 900, y: 500}});
  for (let i = 0; i < 5; i++) tick(cat, mouse);
  assert.equal(cat.state, 'E');
  const typing = baseInputs({cursor: {x: 900, y: 500}, typing: true, caret: {x: 100, y: 900}});
  tick(cat, typing);
  assert.equal(cat.state, 'SW', 'now heads for the anchor instead');
});

test('idle cat eventually takes a nap: tired pose, long sleep, wakes to sit', () => {
  const cat = createCat(WA);
  const still = baseInputs();
  let found = false;
  for (let i = 0; i < 30000; i++) {
    tick(cat, still);
    if (cat.idleAnim === 'sleep') { found = true; break; }
  }
  assert.ok(found, 'a nap eventually starts');
  assert.equal(cat.state, 'yawn', 'tired pose first');
  for (let i = 0; i < NAP_TIRED_TICKS; i++) tick(cat, still);
  assert.equal(cat.state, 'sleep', 'then curls up');
  let woke = false;
  for (let i = 0; i < 250 && !woke; i++) {
    tick(cat, still);
    if (cat.idleAnim === null) woke = true;
  }
  assert.ok(woke, 'nap ends on its own (~19 s)');
});

test('a napping cat startles awake when the cursor moves away', () => {
  const cat = createCat(WA);
  const still = baseInputs();
  for (let i = 0; i < 30000; i++) {
    tick(cat, still);
    if (cat.idleAnim === 'sleep') break;
  }
  assert.equal(cat.idleAnim, 'sleep');
  tick(cat, baseInputs({cursor: {x: 900, y: 500}}));
  assert.equal(cat.state, 'alert');
  assert.equal(cat.idleAnim, null);
});

test('idling near the left wall eventually scratches the wall', () => {
  const cat = createCat(WA);
  const still = baseInputs();
  let found = false;
  for (let i = 0; i < 60000; i++) {
    cat.x = 40;                    // pin the cat beside the west wall
    cat.y = 500;
    cat.wanderTarget = null;
    tick(cat, still);
    if (cat.idleAnim === 'scratchWallW') { found = true; break; }
  }
  assert.ok(found, 'wall scratch joins the antic lottery near an edge');
  assert.equal(cat.state, 'scratchWallW');
});

test('long-idle cat wanders inside the work area, then sits', () => {
  const wa = {x: 100, y: 50, width: 800, height: 600};
  const cat = createCat(wa);
  const still = baseInputs({cursor: {x: 500, y: 350}, screen: wa});
  let wandered = false;
  for (let i = 0; i < WANDER_MIN_IDLE + 8000; i++) {
    tick(cat, still);
    if (cat.wanderTarget) { wandered = true; break; }
  }
  assert.ok(wandered, 'picked a wander target');
  const t = {...cat.wanderTarget};
  assert.ok(t.x >= 132 && t.x <= 868, 'target x inside work area');
  assert.ok(t.y >= 82 && t.y <= 618, 'target y inside work area');
  for (let i = 0; i < 200 && cat.wanderTarget; i++) tick(cat, still);
  assert.equal(cat.wanderTarget, null, 'arrived');
  assert.equal(cat.state, 'sit');
});

test('cat is confined to the work area even when the cursor leaves it', () => {
  const wa = {x: 100, y: 50, width: 800, height: 600};
  const cat = createCat(wa);
  tick(cat, baseInputs({cursor: {x: 500, y: 350}, screen: wa}));
  const outside = baseInputs({cursor: {x: 5, y: 5}, screen: wa});  // in the "top bar"
  for (let i = 0; i < 100; i++) {
    tick(cat, outside);
    assert.ok(cat.x >= 132 && cat.x <= 868, `x clamped (tick ${i}: ${cat.x})`);
    assert.ok(cat.y >= 82 && cat.y <= 618, `y clamped (tick ${i}: ${cat.y})`);
  }
});

test('paw taps alternate paws on consecutive keystroke ticks', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const typing = baseInputs({typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  const f1 = [...cat.frame];
  tick(cat, typing);
  const f2 = [...cat.frame];
  assert.notDeepEqual(f2, f1, 'different paw on the next keystroke');
  tick(cat, typing);
  assert.deepEqual([...cat.frame], f1, 'and back again');
});

test('cat settles and sits when the pointer parks in the top bar', () => {
  const wa = {x: 0, y: 32, width: 1280, height: 768};    // 32px top bar above
  const cat = createCat(wa);
  tick(cat, baseInputs({cursor: {x: 640, y: 416}, screen: wa}));
  const hotCorner = baseInputs({cursor: {x: 0, y: 0}, screen: wa});
  for (let i = 0; i < 100; i++) tick(cat, hotCorner);
  assert.equal(cat.state, 'sit', 'settled instead of running in place forever');
  assert.ok(Math.hypot(cat.x - 32, cat.y - 64) <= CATCH_RADIUS + 1,
    'sits by the nearest reachable point');
});

test('deep-idle naps are never interrupted by wandering', () => {
  const cat = createCat(WA);
  const still = baseInputs();
  let start = false;
  for (let i = 0; i < 120000 && !start; i++) {
    tick(cat, still);
    if (cat.idleAnim === 'sleep' && cat.idleTicks > WANDER_MIN_IDLE) start = true;
  }
  assert.ok(start, 'found a nap past the wander threshold');
  while (cat.idleAnim === 'sleep') {
    tick(cat, still);
    assert.equal(cat.wanderTarget, null, 'no wander fires mid-nap');
  }
});

test('naps run long: still asleep at 15s, awake by ~20s', () => {
  const cat = createCat(WA);
  const still = baseInputs();
  for (let i = 0; i < 30000; i++) {
    tick(cat, still);
    if (cat.idleAnim === 'sleep') break;
  }
  assert.equal(cat.idleAnim, 'sleep');
  for (let i = 0; i < 150; i++) tick(cat, still);
  assert.equal(cat.idleAnim, 'sleep', 'still napping 15s in');
  let woke = false;
  for (let i = 0; i < 100 && !woke; i++) {
    tick(cat, still);
    if (cat.idleAnim === null) woke = true;
  }
  assert.ok(woke, 'wakes on schedule');
});

test('idling near the east wall of an offset work area scratches that wall', () => {
  const wa = {x: 100, y: 50, width: 800, height: 600};
  const cat = createCat(wa);
  const still = baseInputs({cursor: {x: 500, y: 350}, screen: wa});
  let found = false;
  for (let i = 0; i < 60000 && !found; i++) {
    cat.x = 890;                   // pin beside the east wall (edge at 900)
    cat.y = 350;
    cat.wanderTarget = null;
    tick(cat, still);
    if (cat.idleAnim === 'scratchWallE') found = true;
  }
  assert.ok(found, 'east wall scratch offered on an offset work area');
  assert.equal(cat.state, 'scratchWallE');
});

test('typing session expiring mid-run leaves the cat calm where it stopped', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  tick(cat, baseInputs({typing: true, caret: {x: 100, y: 100}}));  // one keystroke
  const quiet = baseInputs();
  for (let i = 0; i < TYPING_TIMEOUT + 3; i++) tick(cat, quiet);
  assert.equal(cat.typeCooldown, 0, 'session over');
  assert.equal(cat.state, 'sit', 'settled into idle life mid-journey');
  assert.ok(distTo(cat, {x: 100, y: 100}) > CATCH_RADIUS,
    'stopped short — never reached the far anchor');
});

test('typing anchor is also clamped to the work area', () => {
  const wa = {x: 100, y: 50, width: 800, height: 600};
  const cat = createCat(wa);
  tick(cat, baseInputs({cursor: {x: 500, y: 350}, screen: wa}));
  const typing = baseInputs({cursor: {x: 500, y: 350}, screen: wa,
    typing: true, caret: {x: 10, y: 10}});           // anchor inside the panel
  for (let i = 0; i < 80; i++) tick(cat, typing);
  assert.equal(cat.x, 132, 'settled on the clamped x');
  assert.equal(cat.y, 82, 'settled on the clamped y');
});

test('after the away delay the cat fetches the cursor and starts moving it', () => {
  const cat = createCat(WA);
  const away = baseInputs({playAllowed: true, playAfter: 30});
  for (let i = 0; i < 31; i++) tick(cat, away);
  assert.ok(cat.playPhase, 'play started once the human had been away long enough');
  let commandedCursor = false;
  for (let i = 0; i < 300; i++) {
    tick(cat, away);
    if (cat.pointerTarget) commandedCursor = true;
  }
  assert.ok(commandedCursor, 'the cat is actually moving the real cursor');
});

test('play never starts while the adapter forbids it', () => {
  const cat = createCat(WA);
  const away = baseInputs({playAllowed: false, playAfter: 30});
  for (let i = 0; i < 500; i++) tick(cat, away);
  assert.equal(cat.playPhase, null);
  assert.equal(cat.pointerTarget, null);
});

test('the instant the human touches anything the cat drops the cursor', () => {
  const cat = createCat(WA);
  const away = baseInputs({playAllowed: true, playAfter: 30});
  for (let i = 0; i < 120; i++) tick(cat, away);
  assert.ok(cat.playPhase, 'was playing');
  tick(cat, baseInputs({playAllowed: true, playAfter: 30, userInput: true}));
  assert.equal(cat.playPhase, null, 'play over');
  assert.equal(cat.pointerTarget, null, 'cursor released where it lay');
  assert.equal(cat.state, 'alert', 'startled');
  assert.equal(cat.awayTicks, 0);
});

test('outside play the cat never touches the cursor', () => {
  const cat = createCat(WA);
  for (let i = 0; i < 400; i++) {
    tick(cat, baseInputs({cursor: {x: 100 + (i % 300), y: 200}}));
    assert.equal(cat.pointerTarget, null, `tick ${i}`);
  }
});

test('shy mode: the cat keeps station ahead of the moving pointer', () => {
  const cat = createCat(WA);
  let cursor = {x: 200, y: 400};
  for (let i = 0; i < 40; i++) {
    cursor = {x: cursor.x + 8, y: 400};
    tick(cat, baseInputs({mode: 'ahead', cursor}));
  }
  assert.ok(cat.x > cursor.x, 'sits in front of the pointer, not on it');
  assert.ok(cat.x - cursor.x < 220, 'but stays in sight');
});

test('shy mode: the cat bolts when the pointer comes at it', () => {
  const cat = createCat(WA);
  let cursor = {x: 400, y: 500};
  for (let i = 0; i < 6; i++) {
    cursor = {x: cursor.x + 8, y: 500};
    tick(cat, baseInputs({mode: 'ahead', cursor}));
  }
  const near = {x: cat.x - 20, y: cat.y};
  const before = Math.hypot(cat.x - near.x, cat.y - near.y);
  tick(cat, baseInputs({mode: 'ahead', cursor: near}));
  assert.equal(cat.state, 'alert', 'startled');
  assert.ok(cat.boltTarget, 'picked an escape route');
  for (let i = 0; i < 25; i++) tick(cat, baseInputs({mode: 'ahead', cursor: near}));
  const after = Math.hypot(cat.x - near.x, cat.y - near.y);
  assert.ok(after > before + 100, `ran away (${Math.round(before)} -> ${Math.round(after)})`);
});

test('menu actions: come here, and take a nap', () => {
  const cat = createCat(WA);
  summonTo(cat, {x: 900, y: 700});
  for (let i = 0; i < 120 && cat.wanderTarget; i++) tick(cat, baseInputs());
  assert.ok(Math.hypot(cat.x - 900, cat.y - 700) < 20, 'came when called');
  napNow(cat);
  tick(cat, baseInputs());
  assert.ok(['yawn', 'sleep'].includes(cat.state), `dozing off (${cat.state})`);
});

test('while its mind is busy the cat stays put and taps its paws', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const busy = baseInputs({busy: true, cursor: {x: 900, y: 900}});
  const frames = new Set();
  for (let i = 0; i < 12; i++) {
    tick(cat, busy);
    assert.equal(cat.state, 'work', `tick ${i}`);
    frames.add(String(cat.frame));
  }
  assert.equal(frames.size, 2, 'both paws take turns');
  assert.equal(cat.x, 500, 'does not chase while working');
  assert.equal(cat.y, 500);
});

test('typing still wins over a busy mind', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  const typing = baseInputs({busy: true, typing: true, caret: {x: 100, y: 100}});
  for (let i = 0; i < 60; i++) tick(cat, typing);
  assert.equal(cat.state, 'pawTap');
  assert.equal(Math.round(cat.x), 100);
});

test('when the answer arrives the cat goes back to normal life', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  for (let i = 0; i < 5; i++) tick(cat, baseInputs({busy: true}));
  tick(cat, baseInputs({busy: false}));
  assert.equal(cat.state, 'sit');
});

test('asking: the cat walks over to the human, then sits up alert', () => {
  const cat = createCat(WA);
  tick(cat, baseInputs());
  summonTo(cat, {x: 200, y: 500});
  const asking = baseInputs({asking: true, busy: true});
  let ticks = 0;
  while (cat.wanderTarget && ticks++ < 100) tick(cat, asking);
  assert.ok(Math.abs(cat.x - 200) <= 16, `arrived (x=${cat.x})`);
  for (let i = 0; i < 5; i++) {
    tick(cat, asking);
    assert.equal(cat.state, 'alert', 'ears up, waiting for an answer');
  }
  const x = cat.x;
  tick(cat, baseInputs({asking: true, cursor: {x: 900, y: 900}}));
  assert.equal(cat.x, x, 'does not chase the pointer while asking');
});
