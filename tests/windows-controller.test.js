import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CatController} from '../windows/src/controller.js';
import {SCHEMA} from '../windows/src/settings.js';

const PRIMARY = {
  bounds: {x: 0, y: 0, width: 1920, height: 1080},
  workArea: {x: 0, y: 0, width: 1920, height: 1040},   // taskbar at the bottom
  primary: true,
};
const SECOND = {
  bounds: {x: 1920, y: 0, width: 1280, height: 1024},
  workArea: {x: 1920, y: 0, width: 1280, height: 984},
  primary: false,
};

function rig({settings = {}, displays = [PRIMARY]} = {}) {
  const values = Object.fromEntries(Object.entries(SCHEMA).map(([k, v]) => [k, v.default]));
  Object.assign(values, settings);
  const listeners = [];
  const r = {
    log: [], answers: [], asked: [], bubble: null, visible: true, pos: null, frame: null,
    size: null, awake: false, moves: [], pointerAt: {x: 960, y: 520}, human: false,
    typed: false, caret: null, zones: [], displays, fullscreen: false, now: 0,
    lastReply: undefined, question: undefined, brain: undefined, usage: undefined,
    agent: {
      status: 'idle', brain: 'test brain', usage: null,
      ask: (text, undelivered) => { r.asked.push(text); r.undelivered = undelivered; },
      answer: (id, choice) => r.answers.push([id, choice]),
      reset: () => r.log.push('reset'),
      destroy: () => r.log.push('agent destroyed'),
    },
    set(key, value) {
      values[key] = value;
      for (const fn of listeners)
        fn(key);
    },
  };
  r.controller = new CatController({
    settings: {get: k => values[k], onChange: fn => listeners.push(fn)},
    screen: {cursor: () => ({...r.pointerAt}), displays: () => r.displays},
    actor: {
      show: () => { r.visible = true; }, hide: () => { r.visible = false; },
      setSize: s => { r.size = s; },
      setFrame: (c, w) => { r.frame = [c, w]; }, setPosition: (x, y) => { r.pos = {x, y}; },
    },
    bubble: {
      show: (text, kind, id, ready) => { r.bubble = {text, kind, id, ready}; },
      hide: () => { r.bubble = null; },
      size: () => ({width: 200, height: 60}),
      setPosition: (x, y) => { r.bubblePos = {x, y}; },
    },
    pointer: {
      available: true,
      consumeUserInput: () => { const h = r.human; r.human = false; return {moved: h, any: h}; },
      moveTo: (x, y) => { r.moves.push({x, y}); r.pointerAt = {x: Math.round(x), y: Math.round(y)}; },
      expect: () => {}, release: () => r.log.push('released'),
    },
    tracker: {
      consumeTyping: () => { const t = r.typed; r.typed = false; return t; },
      get caret() { return r.caret; },
    },
    zones: {get rects() { return r.zones; }, invalidate: () => r.log.push('zones invalidated')},
    awake: {acquire: () => { r.awake = true; }, release: () => { r.awake = false; }},
    panel: {
      setLastReply: (text, kind) => { r.lastReply = text && {text, kind}; },
      setQuestion: q => { r.question = q; },
      setBrain: b => { r.brain = b; }, setUsage: u => { r.usage = u; },
    },
    connectAgent: handlers => { r.agentSays = handlers; return r.agent; },
    fullscreen: () => r.fullscreen,
    now: () => r.now,
  });
  r.controller.start();
  r.ticks = (n, each) => {
    for (let i = 0; i < n; i++) {
      each?.(i);
      r.now += 100;
      r.controller.tick();
    }
  };
  r.moveMouse = (x, y) => { r.pointerAt = {x, y}; r.human = true; };
  r.type = (caret = {x: 400, y: 300, height: 20, eob: true, win: {x: 100, y: 100, width: 900, height: 700}}) => {
    r.typed = true;
    r.caret = caret;
  };
  return r;
}
const near = (a, b, d) => Math.hypot(a.x - b.x, a.y - b.y) <= d;
const shows = (r, ...frames) => frames.some(f => f[0] === r.frame[0] && f[1] === r.frame[1]);

test('the cat chases the pointer and stops beside it', () => {
  const r = rig();
  r.moveMouse(200, 200);
  r.ticks(100);
  assert.ok(near(r.pos, {x: 200, y: 200}, 50), JSON.stringify(r.pos));
});

test('the cat never walks onto the taskbar', () => {
  const r = rig();
  r.moveMouse(960, 1075);
  r.ticks(100);
  assert.ok(r.pos.y + 32 <= 1040, `bottom edge at ${r.pos.y + 32}`);
});

test('the cat follows the pointer to a second display', () => {
  const r = rig({displays: [PRIMARY, SECOND]});
  r.moveMouse(2600, 500);
  r.ticks(200);
  assert.ok(near(r.pos, {x: 2600, y: 500}, 50), JSON.stringify(r.pos));
});

test('with no display at all it keeps the last work area instead of failing', () => {
  const r = rig();
  r.ticks(2);
  r.displays = [];
  r.ticks(5);
  assert.ok(r.pos.x > 0 && r.pos.x < 1920);
});

test('typing brings the cat beside the text, tapping', () => {
  const r = rig();
  r.ticks(60, () => r.type());
  assert.ok(near(r.pos, {x: 490, y: 332}, 1), JSON.stringify(r.pos));
  assert.ok(shows(r, [5, 0], [6, 0]));
});

test('turning the cat off hides it and answers open questions with no', () => {
  const r = rig();
  r.agentSays.onConfirm('q1', 'Open example.com?');
  r.ticks(3);
  assert.equal(r.question.id, 'q1');
  r.set('enabled', false);
  assert.equal(r.visible, false);
  assert.equal(r.bubble, null);
  assert.deepEqual(r.answers, [['q1', 'deny']]);
  assert.equal(r.question, null);
  const before = r.pos;
  r.moveMouse(10, 10);
  r.ticks(20);
  assert.deepEqual(r.pos, before);
});

test('a cat that is off refuses tools and ignores talk', () => {
  const r = rig({settings: {enabled: false}});
  r.agentSays.onConfirm('q1', 'Open example.com?');
  assert.deepEqual(r.answers, [['q1', 'deny']]);
  r.controller.talk('hello');
  assert.deepEqual(r.asked, []);
});

test('to ask, the cat comes to just below the pointer and then shows the buttons', () => {
  const r = rig();
  r.pointerAt = {x: 300, y: 300};
  r.agentSays.onConfirm('q1', 'Open example.com?');
  r.ticks(1);
  assert.deepEqual([r.bubble.kind, r.bubble.id, r.bubble.ready], ['confirm', 'q1', false]);
  r.ticks(100);
  assert.equal(r.bubble.ready, true);
  assert.ok(near(r.pos, {x: 300, y: 356}, 17), JSON.stringify(r.pos));
  r.controller.answer('q1', 'always');
  assert.deepEqual(r.answers, [['q1', 'always']]);
  r.ticks(1);
  assert.equal(r.bubble, null);
});

test('talking shows dots, then the answer, and remembers it for the talk box', () => {
  const r = rig();
  r.controller.talk('hi');
  assert.deepEqual(r.asked, ['hi']);
  r.ticks(1);
  assert.equal(r.bubble.kind, 'thinking');
  r.agentSays.onSay('Mrrp!', 'reply');
  r.ticks(1);
  assert.deepEqual([r.bubble.text, r.bubble.kind], ['Mrrp!', 'reply']);
  assert.deepEqual(r.lastReply, {text: 'Mrrp!', kind: 'reply'});
});

test('a question that cannot be delivered is explained', () => {
  const r = rig();
  r.controller.talk('hi');
  r.undelivered('Still waking up... try again in a moment.');
  r.ticks(1);
  assert.equal(r.bubble.kind, 'problem');
});

test('the bubble steps aside while you type and comes back', () => {
  const r = rig();
  r.agentSays.onSay('A long enough answer', 'reply');
  r.ticks(1);
  assert.ok(r.bubble);
  r.type();
  r.ticks(1);
  assert.equal(r.bubble, null);
  r.ticks(30);
  assert.equal(r.bubble.text, 'A long enough answer');
});

test('after the play delay the cat takes the pointer and keeps the screen awake', () => {
  const r = rig({settings: {'play-idle-delay': 30}});
  r.ticks(290);
  assert.equal(r.moves.length, 0);
  assert.equal(r.awake, false);
  r.ticks(200);
  assert.ok(r.moves.length > 0);
  assert.equal(r.awake, true);
});

test('any human input makes it let go at once', () => {
  const r = rig({settings: {'play-idle-delay': 30}});
  r.ticks(500);
  r.log.length = 0;
  r.moves.length = 0;
  r.human = true;
  r.ticks(1);
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.log, ['released']);
  assert.equal(r.awake, false);
});

for (const [why, prepare] of [
  ['play is switched off', r => r.set('play-enabled', false)],
  ['something is fullscreen', r => { r.fullscreen = true; }],
  ['the PC is locked', r => r.controller.setLocked(true)],
]) {
  test(`the cat never takes the pointer while ${why}`, () => {
    const r = rig({settings: {'play-idle-delay': 30}});
    prepare(r);
    r.ticks(600);
    assert.deepEqual(r.moves, []);
  });
}

test('locking the PC mid-play lets go of the pointer and the screen', () => {
  const r = rig({settings: {'play-idle-delay': 30}});
  r.ticks(500);
  assert.equal(r.awake, true);
  r.controller.setLocked(true);
  assert.equal(r.awake, false);
  r.moves.length = 0;
  r.controller.setLocked(false);
  r.ticks(100);
  assert.deepEqual(r.moves, [], 'the wait starts over after unlocking');
});

test('keep-awake: off never holds the screen, always does while the cat is on', () => {
  const off = rig({settings: {'keep-awake': 'off', 'play-idle-delay': 30}});
  off.ticks(500);
  assert.ok(off.moves.length > 0);
  assert.equal(off.awake, false);
  const always = rig({settings: {'keep-awake': 'always'}});
  assert.equal(always.awake, true);
  always.set('enabled', false);
  assert.equal(always.awake, false);
});

test('changing the size resizes the cat where it stands', () => {
  const r = rig();
  r.ticks(1);
  const before = r.pos;
  r.set('size', 3);
  assert.equal(r.size, 3);
  r.ticks(1);
  assert.deepEqual(r.pos, before);
});

test('switching text avoidance off stops asking for text areas', () => {
  const r = rig();
  let reads = 0;
  Object.defineProperty(r, 'zones', {get: () => { reads++; return []; }});
  r.ticks(2);
  assert.equal(reads, 2);
  r.set('avoid-text', false);
  assert.ok(r.log.includes('zones invalidated'));
  r.ticks(2);
  assert.equal(reads, 2);
});

test('the talk box shows the brain and spending, and drops questions if the agent dies', () => {
  const r = rig();
  r.agent.usage = {spent: 0.5, limit: 2};
  r.agentSays.onChange();
  assert.equal(r.brain, 'test brain');
  assert.deepEqual(r.usage, {spent: 0.5, limit: 2});
  r.agentSays.onConfirm('q1', 'Really?');
  r.agent.status = 'offline';
  r.agentSays.onChange();
  assert.equal(r.question, null);
  r.ticks(1);
  assert.equal(r.bubble, null);
});

test('the cat looks at work while the agent thinks, but not for ever', () => {
  const r = rig();
  r.agent.status = 'thinking';
  r.ticks(10);
  assert.equal(r.bubble.kind, 'thinking');
  r.ticks(1500);
  assert.equal(r.bubble, null);
});

test('come here, nap and new chat', () => {
  const r = rig();
  r.pointerAt = {x: 1500, y: 800};
  r.controller.comeHere();
  r.ticks(100);
  assert.ok(near(r.pos, {x: 1500, y: 800}, 17), JSON.stringify(r.pos));
  r.controller.takeNap();
  r.ticks(20);
  assert.ok(shows(r, [2, 0], [2, 1]));
  r.controller.newChat();
  assert.ok(r.log.includes('reset'));
  r.ticks(1);
  assert.match(r.bubble.text, /^Fresh start!/);
});

// By the clock, in the corners, on the taskbar: places the cat itself can't go.
for (const [where, pointerAt] of Object.entries({
  'on the tray icon': {x: 1800, y: 1060},
  'just above the taskbar': {x: 900, y: 1035},
  'at the left edge': {x: 2, y: 500},
  'at the right edge': {x: 1919, y: 500},
  'on the other display': {x: 2500, y: 400},
  'on the taskbar of the other display': {x: 3190, y: 1010},
})) {
  test(`with the pointer ${where} the cat still gets there to ask`, () => {
    const r = rig({displays: [PRIMARY, SECOND]});
    r.pointerAt = pointerAt;
    r.agentSays.onConfirm('q1', 'Open example.com?');
    r.ticks(300);
    assert.equal(r.bubble.ready, true, JSON.stringify(r.pos));
    assert.ok(near(r.pos, pointerAt, 130), JSON.stringify(r.pos));
  });

  test(`"come here" works with the pointer ${where}`, () => {
    const r = rig({displays: [PRIMARY, SECOND], settings: {'play-enabled': false}});
    r.pointerAt = pointerAt;
    r.controller.comeHere();
    r.ticks(250);
    assert.ok(near(r.pos, pointerAt, 90), JSON.stringify(r.pos));
    const there = {...r.pos};
    r.ticks(5);
    assert.deepEqual(r.pos, there, 'it stands still');
  });
}
