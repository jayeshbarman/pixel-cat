// Pure behavior core. RULE: nothing under core/ may import GNOME/GJS modules.
import {ANIMATIONS} from './sprites.js';

export const TICK_MS = 100;

export const SPEED = 16;               // px per tick while running
export const CATCH_RADIUS = 48;        // close enough to stop chasing
export const TYPING_TIMEOUT = 20;      // ticks typing stays "active" after last key
export const IDLE_ANIM_MIN = 10;       // idle ticks before antics may start
export const IDLE_ANIM_CHANCE = 1 / 200; // per-tick chance of starting an antic
export const NAP_TIRED_TICKS = 8;      // "tired" pose shown before curling up
export const NAP_END_TICK = 192;       // nap length (~19 s), then wake to sit
export const SCRATCH_TICKS = 10;       // length of a scratch antic
export const ALERT_MAX = 7;            // cap for the startled countdown
export const WANDER_MIN_IDLE = 600;    // idle ticks (60 s) before wandering allowed
export const WANDER_CHANCE = 1 / 400;  // per-tick chance once eligible

const DIRECTIONS = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
const EDGE = 32;                       // "near a wall" distance for wall scratches
const HALF = 32;                       // half the on-screen cat

// workArea: {x, y, width, height} — the desktop minus panels and docks.
export function createCat(workArea, seed = 1) {
  return {
    x: workArea.x + workArea.width / 2,
    y: workArea.y + workArea.height / 2,
    state: 'sit',
    stateTicks: 0,
    frame: ANIMATIONS.sit.frames[0],
    idleTicks: 0,
    idleAnim: null,     // null | 'sleep' | 'scratch' | 'scratchWall{N,S,E,W}'
    idleAnimTick: 0,
    typeCooldown: 0,
    caretTarget: null,
    wanderTarget: null,
    lastCursor: null,
    lastInput: null,    // 'mouse' | 'keyboard' | null — "whatever was touched last wins"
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

function clampToScreen(cat, wa) {
  cat.x = Math.min(Math.max(cat.x, wa.x + HALF), wa.x + wa.width - HALF);
  cat.y = Math.min(Math.max(cat.y, wa.y + HALF), wa.y + wa.height - HALF);
}

function runToward(cat, target, wa) {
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
  clampToScreen(cat, wa);
}

function resetIdleAnim(cat) {
  cat.idleAnim = null;
  cat.idleAnimTick = 0;
}

export function tick(cat, inputs) {
  const c = inputs.cursor;
  const wa = inputs.screen;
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

  // 1. Typing wins while active and the keyboard was the last thing touched.
  //    The anchor (inputs.caret) is a fixed spot beside the text; the cat runs
  //    there once, plants itself, and mimics the typing: paws tap only on
  //    ticks that carried a real keystroke.
  if (cat.typeCooldown > 0 && cat.caretTarget && cat.lastInput === 'keyboard') {
    cat.wanderTarget = null;
    resetIdleAnim(cat);
    cat.idleTicks = 0;
    if (dist(cat, cat.caretTarget) > SPEED) {
      runToward(cat, cat.caretTarget, wa);
    } else {
      cat.x = cat.caretTarget.x;   // land exactly: "close" could cover the text
      cat.y = cat.caretTarget.y;
      clampToScreen(cat, wa);
      if (inputs.typing) setAnim(cat, 'pawTap');
      else setAnim(cat, 'sit');
    }
    return cat;
  }

  // 2. Chase the mouse.
  if (cat.lastInput === 'mouse' && dist(cat, c) > CATCH_RADIUS) {
    cat.wanderTarget = null;
    resetIdleAnim(cat);
    // Reel behavior: a long-idle cat startles for a few ticks before dashing.
    if (cat.idleTicks > 1) {
      setAnim(cat, 'alert');
      cat.idleTicks = Math.min(cat.idleTicks, ALERT_MAX) - 1;
      return cat;
    }
    runToward(cat, c, wa);
    return cat;
  }

  // 3. Wander in progress.
  if (cat.wanderTarget) {
    if (dist(cat, cat.wanderTarget) <= SPEED) {
      cat.wanderTarget = null;
      cat.idleTicks = 0;           // freshly settled; antics can build up again
      setAnim(cat, 'sit');
    } else {
      runToward(cat, cat.wanderTarget, wa);
    }
    return cat;
  }

  // 4. Idle life (port of the oneko.js idle system).
  cat.idleTicks++;

  // 4a. Very long idle: occasionally stroll somewhere else in the work area.
  if (cat.idleTicks >= WANDER_MIN_IDLE && rand(cat) < WANDER_CHANCE) {
    resetIdleAnim(cat);
    cat.wanderTarget = {
      x: wa.x + EDGE + rand(cat) * (wa.width - 2 * EDGE),
      y: wa.y + EDGE + rand(cat) * (wa.height - 2 * EDGE),
    };
    setAnim(cat, 'alert');
    return cat;
  }

  // 4b. Maybe start an antic: usually a nap or a self-scratch; near a work-area
  //     edge, scratching the "wall" joins the lottery (classic oneko charm).
  if (cat.idleAnim === null && cat.idleTicks > IDLE_ANIM_MIN &&
      rand(cat) < IDLE_ANIM_CHANCE) {
    const options = ['sleep', 'scratch'];
    if (cat.x < wa.x + EDGE + HALF) options.push('scratchWallW');
    if (cat.y < wa.y + EDGE + HALF) options.push('scratchWallN');
    if (cat.x > wa.x + wa.width - EDGE - HALF) options.push('scratchWallE');
    if (cat.y > wa.y + wa.height - EDGE - HALF) options.push('scratchWallS');
    cat.idleAnim = options[Math.floor(rand(cat) * options.length)];
    cat.idleAnimTick = 0;
  }

  // 4c. Play the antic, or just sit.
  if (cat.idleAnim === 'sleep') {
    if (cat.idleAnimTick < NAP_TIRED_TICKS) setAnim(cat, 'yawn');
    else setAnim(cat, 'sleep');
    if (cat.idleAnimTick > NAP_END_TICK) resetIdleAnim(cat);
    else cat.idleAnimTick++;
  } else if (cat.idleAnim !== null) {
    setAnim(cat, cat.idleAnim);
    if (cat.idleAnimTick > SCRATCH_TICKS) resetIdleAnim(cat);
    else cat.idleAnimTick++;
  } else {
    setAnim(cat, 'sit');
  }
  return cat;
}
