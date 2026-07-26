// Pure behavior core. RULE: nothing under core/ may import GNOME/GJS modules.
import {ANIMATIONS} from './sprites.js';

export const TICK_MS = 100;

export const SPEED = 16;             // px per tick while running
export const CATCH_RADIUS = 48;      // close enough to stop chasing
export const TYPING_TIMEOUT = 20;    // ticks typing stays "active" after last key
export const SCRATCH_START = 50;     // idle ticks (5 s): start scratching
export const SCRATCH_END = 62;       //   ...for 12 ticks, then sit again
export const YAWN_START = 200;       // idle ticks (20 s): yawn...
export const SLEEP_START = 210;      //   ...then sleep
export const WANDER_MIN_IDLE = 600;  // idle ticks (60 s) before wandering allowed
export const WANDER_CHANCE = 1 / 400; // per-tick chance once eligible

const DIRECTIONS = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

export function createCat(screenW, screenH, seed = 1) {
  return {
    x: screenW / 2,
    y: screenH / 2,
    state: 'sit',
    stateTicks: 0,
    frame: ANIMATIONS.sit.frames[0],
    idleTicks: 0,
    typeCooldown: 0,
    caretTarget: null,
    wanderTarget: null,
    lastCursor: null,
    lastInput: null,   // 'mouse' | 'keyboard' | null — "whatever was touched last wins"
    rng: seed >>> 0,
  };
}

// Deterministic LCG so tests are reproducible; returns [0, 1).
function rand(cat) {
  cat.rng = (cat.rng * 1664525 + 1013904223) >>> 0;
  return cat.rng / 4294967296;
}

function dist(cat, p) {
  return Math.hypot(p.x - cat.x, p.y - cat.y);
}

function setAnim(cat, name) {
  if (cat.state === name) cat.stateTicks++;
  else { cat.state = name; cat.stateTicks = 0; }
  const anim = ANIMATIONS[name];
  cat.frame = anim.frames[Math.floor(cat.stateTicks / anim.rate) % anim.frames.length];
}

function directionName(dx, dy) {
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'][((sector % 8) + 8) % 8];
}

function clampToScreen(cat, screen) {
  cat.x = Math.min(Math.max(cat.x, 32), screen.width - 32);
  cat.y = Math.min(Math.max(cat.y, 32), screen.height - 32);
}

function runToward(cat, target, screen) {
  if (!DIRECTIONS.has(cat.state) && cat.state !== 'alert') {
    setAnim(cat, 'alert');           // one startled frame before dashing off
    return;
  }
  const dx = target.x - cat.x;
  const dy = target.y - cat.y;
  const d = Math.hypot(dx, dy);
  const step = Math.min(SPEED, d);
  cat.x += (dx / d) * step;
  cat.y += (dy / d) * step;
  setAnim(cat, directionName(dx, dy));
  clampToScreen(cat, screen);
}

export function tick(cat, inputs) {
  const c = inputs.cursor;
  const cursorMoved = cat.lastCursor !== null &&
    (Math.abs(c.x - cat.lastCursor.x) > 2 || Math.abs(c.y - cat.lastCursor.y) > 2);
  cat.lastCursor = {x: c.x, y: c.y};

  if (inputs.typing && inputs.caret) {
    cat.typeCooldown = TYPING_TIMEOUT;
    cat.caretTarget = {x: inputs.caret.x, y: inputs.caret.y};
    cat.lastInput = 'keyboard';
  } else if (cat.typeCooldown > 0) {
    cat.typeCooldown--;
  }
  if (cursorMoved) cat.lastInput = 'mouse';

  cat.idleTicks = (inputs.typing || cursorMoved) ? 0 : cat.idleTicks + 1;

  // 1. Typing wins while active and the keyboard was the last thing touched.
  if (cat.typeCooldown > 0 && cat.caretTarget && cat.lastInput === 'keyboard') {
    cat.wanderTarget = null;
    if (dist(cat, cat.caretTarget) > SPEED) {
      runToward(cat, cat.caretTarget, inputs.screen);
    } else {
      // Land exactly on the target: it is offset above the text line, and
      // stopping merely "close" (as the mouse chase does) could leave the
      // cat sitting on the words being typed.
      cat.x = cat.caretTarget.x;
      cat.y = cat.caretTarget.y;
      clampToScreen(cat, inputs.screen);
      setAnim(cat, 'pawTap');
    }
    return cat;
  }

  // 2. Chase the mouse.
  if (cat.lastInput === 'mouse' && dist(cat, c) > CATCH_RADIUS) {
    cat.wanderTarget = null;
    runToward(cat, c, inputs.screen);
    return cat;
  }

  // 3. Wander in progress.
  if (cat.wanderTarget) {
    if (dist(cat, cat.wanderTarget) <= SPEED) {
      cat.wanderTarget = null;
      cat.idleTicks = SCRATCH_END;   // sit a while before dozing off again
      setAnim(cat, 'sit');
    } else {
      runToward(cat, cat.wanderTarget, inputs.screen);
    }
    return cat;
  }

  // 4. Maybe start wandering.
  if (cat.idleTicks >= WANDER_MIN_IDLE && rand(cat) < WANDER_CHANCE) {
    cat.wanderTarget = {
      x: 32 + rand(cat) * (inputs.screen.width - 64),
      y: 32 + rand(cat) * (inputs.screen.height - 64),
    };
    setAnim(cat, 'alert');
    return cat;
  }

  // 5. Idle ladder: sit → scratch → sit → yawn → sleep.
  if (cat.idleTicks >= SLEEP_START) setAnim(cat, 'sleep');
  else if (cat.idleTicks >= YAWN_START) setAnim(cat, 'yawn');
  else if (cat.idleTicks >= SCRATCH_START && cat.idleTicks < SCRATCH_END) setAnim(cat, 'scratch');
  else setAnim(cat, 'sit');
  return cat;
}
