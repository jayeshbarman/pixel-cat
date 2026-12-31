import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {HelperLink} from '../windows/src/helperLink.js';
import {PointerDriver} from '../windows/src/pointer.js';
import {CatController} from '../windows/src/controller.js';
import {SCHEMA} from '../windows/src/settings.js';

// A stand-in for pixel-cat-helper.exe on a display scaled by `scale`.
function rig({scale = 1, ready = true} = {}) {
  const r = {children: [], timers: [], now: 0, real: {x: 960, y: 520}};
  const start = () => {
    const child = new EventEmitter();
    child.sent = [];
    child.stdout = Object.assign(new EventEmitter(), {setEncoding() {}});
    child.stdin = Object.assign(new EventEmitter(), {
      write: line => { child.sent.push(JSON.parse(line)); r.onSend?.(child, child.sent.at(-1)); },
      end: () => {},
    });
    child.kill = () => { child.killed = true; };
    child.say = (...messages) =>
      child.stdout.emit('data', messages.map(m => `${JSON.stringify(m)}\n`).join(''));
    r.children.push(child);
    return child;
  };
  const down = p => ({x: Math.floor(p.x / scale), y: Math.floor(p.y / scale)});
  r.link = new HelperLink({
    start,
    toDip: down,
    toPhysical: p => ({x: Math.round(p.x * scale), y: Math.round(p.y * scale)}),
    rectToDip: b => ({...down(b), width: b.width / scale, height: b.height / scale}),
    now: () => r.now,
    setTimer: (fn, ms) => { r.timers.push({fn, ms}); return r.timers.length; },
    clearTimer: () => {},
  });
  r.pointer = new PointerDriver(r.link);
  Object.defineProperty(r, 'child', {get: () => r.children.at(-1)});
  if (ready)
    r.child.say({t: 'ready'});
  // The pointer as Electron would report it.
  r.cursor = () => down(r.real);
  // Carry out moves at once, as the real helper does.
  r.obey = () => {
    r.onSend = (child, m) => {
      if (m.cmd !== 'move')
        return;
      r.real = {x: m.x, y: m.y};
      child.say({t: 'moved', id: m.id, x: m.x, y: m.y});
    };
  };
  return r;
}
const CARET = {x: 600, y: 300, height: 30, eob: true, win: {x: 150, y: 150, width: 900, height: 750}};

// --- the link ---------------------------------------------------------------

test('nothing is available until the helper says it is ready', () => {
  const r = rig({ready: false});
  assert.equal(r.link.available, false);
  r.child.say({t: 'ready'});
  assert.equal(r.link.available, true);
});

test('messages may arrive in pieces or several at a time', () => {
  const r = rig({ready: false});
  r.child.stdout.emit('data', '{"t":"rea');
  assert.equal(r.link.available, false);
  r.child.stdout.emit('data', 'dy"}\n{"t":"state","fullscreen":true}\n{"t":"sta');
  assert.equal(r.link.available, true);
  assert.equal(r.link.fullscreen, true);
  r.child.stdout.emit('data', 'te","fullscreen":false}\r\n');
  assert.equal(r.link.fullscreen, false);
});

test('junk from the helper is ignored', () => {
  const r = rig();
  r.child.stdout.emit('data', 'warning: something\n\nnull\n[1]\n{"t":"zones"}\n{"t":"typed"}\n{"t":"future"}\n');
  assert.equal(r.link.available, true);
  assert.equal(r.link.consumeTyping(), false);
  assert.deepEqual(r.link.rects, []);
});

test('typing is reported once, with the caret in DIPs', () => {
  const r = rig({scale: 1.5});
  r.child.say({t: 'typed', caret: CARET});
  assert.equal(r.link.consumeTyping(), true);
  assert.equal(r.link.consumeTyping(), false);
  assert.deepEqual(r.link.caret, {
    x: 400, y: 200, height: 20, eob: true, win: {x: 100, y: 100, width: 600, height: 500}});
});

test('an unknown end-of-text stays unknown, so the core treats it as blank', () => {
  const r = rig();
  const {eob, ...rest} = CARET;
  r.child.say({t: 'typed', caret: rest});
  assert.equal(r.link.caret.eob, undefined);
});

test('text areas are asked for at most every 5 s, and again after invalidate', () => {
  const r = rig({scale: 2});
  const asks = () => r.child.sent.filter(m => m.cmd === 'zones').length;
  assert.deepEqual(r.link.rects, []);
  r.child.say({t: 'zones', rects: [{x: 20, y: 40, width: 200, height: 100}]});
  assert.deepEqual(r.link.rects, [{x: 10, y: 20, width: 100, height: 50}]);
  r.now = 4900;
  r.link.rects;
  assert.equal(asks(), 1);
  r.now = 5000;
  r.link.rects;
  assert.equal(asks(), 2);
  r.child.say({t: 'zones', rects: []});
  r.link.invalidate();
  r.link.rects;
  assert.equal(asks(), 3);
});

test('a slow scan is not piled up with more requests', () => {
  const r = rig();
  for (r.now = 0; r.now < 20000; r.now += 100)
    r.link.rects;
  assert.equal(r.child.sent.filter(m => m.cmd === 'zones').length, 1);
});

test('a helper that dies takes only its own features with it, and comes back', () => {
  const r = rig();
  r.child.say({t: 'typed', caret: CARET}, {t: 'state', fullscreen: true},
    {t: 'zones', rects: [{x: 0, y: 0, width: 9, height: 9}]});
  r.child.emit('exit', 1);
  assert.equal(r.link.available, false);
  assert.equal(r.link.consumeTyping(), false);
  assert.equal(r.link.caret, null);
  assert.equal(r.link.fullscreen, false);
  assert.deepEqual(r.link.rects, []);
  r.pointer.moveTo(5, 5);                       // must not throw
  assert.equal(r.timers.length, 1);
  r.timers[0].fn();
  r.child.say({t: 'ready'});
  assert.equal(r.link.available, true);
});

test('a helper that cannot run at all is retried ever more slowly', () => {
  const r = rig({ready: false});
  for (let i = 0; i < 9; i++) {
    r.child.emit('error', new Error('blocked by antivirus'));
    r.child.emit('exit', null);                 // both may fire for one failure
    r.timers.at(-1).fn();
  }
  assert.deepEqual(r.timers.map(t => t.ms),
    [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
});

test('after a long healthy run a crash is retried quickly again', () => {
  const r = rig({ready: false});
  r.child.emit('exit', 1);
  r.timers.at(-1).fn();
  r.child.emit('exit', 1);
  r.timers.at(-1).fn();
  r.child.say({t: 'ready'});
  r.now += 120000;
  r.child.emit('exit', 1);
  assert.equal(r.timers.at(-1).ms, 1000);
});

test('closing the link stops the helper for good', () => {
  const r = rig();
  r.link.destroy();
  assert.equal(r.child.killed, true);
  r.child.emit('exit', 0);
  assert.equal(r.timers.length, 0);
});

// --- whose hand is on the mouse? ---------------------------------------------

test('plain mouse movement is the human, even when the cat holds nothing', () => {
  const r = rig();
  assert.deepEqual(r.pointer.consumeUserInput({x: 100, y: 100}), {moved: false, any: false});
  assert.deepEqual(r.pointer.consumeUserInput({x: 100, y: 100}), {moved: false, any: false});
  assert.deepEqual(r.pointer.consumeUserInput({x: 110, y: 100}), {moved: true, any: true});
  assert.deepEqual(r.pointer.consumeUserInput({x: 110, y: 100}), {moved: false, any: false});
});

test('slow movement adds up until it counts', () => {
  const r = rig();
  const seen = [];
  for (let x = 100; x < 110; x++)
    seen.push(r.pointer.consumeUserInput({x, y: 100}).moved);
  assert.ok(seen.includes(true));
});

test('a click counts as the mouse, a key press does not', () => {
  const r = rig();
  const at = {x: 5, y: 5};
  r.pointer.consumeUserInput(at);
  r.child.say({t: 'input', kind: 'key'});
  assert.deepEqual(r.pointer.consumeUserInput(at), {moved: false, any: true});
  r.child.say({t: 'input', kind: 'mouse'});
  assert.deepEqual(r.pointer.consumeUserInput(at), {moved: true, any: true});
  assert.deepEqual(r.pointer.consumeUserInput(at), {moved: false, any: false});
});

test('the cat\'s own move is not human, even when confirmed late', () => {
  const r = rig();
  r.pointer.consumeUserInput(r.cursor());
  r.pointer.moveTo(700, 400);
  assert.equal(r.pointer.consumeUserInput(r.cursor()).any, false, 'not carried out yet');
  r.real = {x: 700, y: 400};
  assert.equal(r.pointer.consumeUserInput(r.cursor()).any, false, 'carried out, not confirmed');
  r.child.say({t: 'moved', id: r.child.sent.at(-1).id, x: 700, y: 400});
  assert.equal(r.pointer.consumeUserInput(r.cursor()).any, false);
  r.real = {x: 710, y: 400};
  assert.deepEqual(r.pointer.consumeUserInput(r.cursor()), {moved: true, any: true});
});

test('while the cat holds the pointer still, a nudge is the human', () => {
  const r = rig();
  r.pointer.expect({x: 50, y: 50});
  assert.equal(r.pointer.consumeUserInput({x: 51, y: 50}).any, false);
  assert.equal(r.pointer.consumeUserInput({x: 60, y: 50}).any, true);
});

// --- the whole cat on a helper -------------------------------------------------

function catOn(r, settings = {}) {
  const values = Object.fromEntries(Object.entries(SCHEMA).map(([k, v]) => [k, v.default]));
  Object.assign(values, settings);
  const wa = {x: 0, y: 0, width: 1280, height: 680};
  const nothing = () => {};
  const cat = {};
  const controller = new CatController({
    settings: {get: k => values[k], onChange: nothing},
    screen: {cursor: r.cursor, displays: () => [{bounds: wa, workArea: wa, primary: true}]},
    actor: {show: nothing, hide: nothing, setSize: nothing, setFrame: nothing,
      setPosition: (x, y) => { cat.x = x; cat.y = y; }},
    bubble: {show: nothing, hide: nothing, setPosition: nothing, size: () => ({width: 0, height: 0})},
    pointer: r.pointer, tracker: r.link, zones: r.link,
    awake: {acquire: () => { cat.playing = true; }, release: () => { cat.playing = false; }},
    panel: {setLastReply: nothing, setQuestion: nothing, setBrain: nothing, setUsage: nothing},
    connectAgent: () => ({status: 'idle', destroy: nothing}),
    fullscreen: () => r.link.fullscreen, now: () => r.now,
  });
  controller.start();
  cat.ticks = (n, each) => {
    for (let i = 0; i < n; i++) {
      each?.(i);
      r.now += 100;
      controller.tick();
    }
  };
  return cat;
}

test('moving the mouse, without any click, makes the cat chase it', () => {
  const r = rig();
  const cat = catOn(r);
  cat.ticks(5);
  cat.ticks(100, i => { r.real = {x: 200 + Math.min(i, 50), y: 200}; });
  assert.ok(Math.hypot(cat.x - 250, cat.y - 200) < 50, `cat at ${cat.x},${cat.y}`);
});

test('typing brings the cat to the text although every key is also input', () => {
  const r = rig();
  const cat = catOn(r);
  cat.ticks(80, () => r.child.say({t: 'input', kind: 'key'}, {t: 'typed', caret: CARET}));
  assert.deepEqual([cat.x, cat.y], [690, 332]);
});

for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
  test(`at ${scale * 100}% scaling the cat plays for minutes without fooling itself`, () => {
    const r = rig({scale});
    r.obey();
    const cat = catOn(r, {'play-idle-delay': 30});
    cat.ticks(400);
    let stopped = 0;
    cat.ticks(3000, () => { stopped += cat.playing ? 0 : 1; });
    assert.equal(stopped, 0);
    assert.ok(r.child.sent.filter(m => m.cmd === 'move').length > 500);
    r.real = {x: r.real.x + 10 * scale, y: r.real.y};
    cat.ticks(1);
    assert.equal(cat.playing, false, 'a real nudge takes it back');
  });
}

test('if the helper dies while the cat plays, the game just ends', () => {
  const r = rig();
  r.obey();
  const cat = catOn(r, {'play-idle-delay': 30});
  cat.ticks(500);
  assert.equal(cat.playing, true);
  r.child.emit('exit', 1);
  cat.ticks(1);
  assert.equal(cat.playing, false);
});
