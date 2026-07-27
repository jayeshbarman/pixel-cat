// The fetch-and-drag game: the cat collects the real mouse cursor and carries
// it around blank space so the machine never falls asleep.
// Pure planner — it decides, the adapter actuates. No GNOME/GJS imports here.
//
// stepPlay() returns {target, anim, pointer, done}:
//   target  — where the cat should walk this tick (null = stay put)
//   anim    — animation to force while standing still (null = walking frames)
//   pointer — where the real cursor should be moved to (null = don't touch it)
//   done    — play cannot continue (nowhere safe); caller should stop playing
import {isSafe, segmentHitsAvoid, pickSafePoint, nudgeToSafe} from './safeZone.js';

export const GRAB_DIST = 20;      // close enough to pounce on the cursor
export const POUNCE_TICKS = 5;    // pause on the pounce before setting off
export const PAW_TICKS = 25;      // ~2.5 s of batting it about at each stop
export const REST_TICKS = 150;    // ~15 s curled up next to it
export const REST_EVERY = 4;      // rounds of carrying between rests
export const REST_NUDGE = 50;     // twitch the cursor every 5 s while resting
export const ARRIVE_DIST = 18;    // "we're there" radius for a carry target
export const TRIP_MIN = 120;      // don't bother carrying it a trivial distance
export const PAW_OFFSET = {x: 18, y: 12};  // where the cursor rides on the cat
export const PAW_CIRCLE = 10;     // radius the cursor is swirled while pawing
const CARRY_TRIES = 12;

export function startPlay(cat) {
  cat.playPhase = 'approach';
  cat.playTicks = 0;
  cat.playRounds = 0;
  cat.playTarget = null;
}

export function stopPlay(cat) {
  cat.playPhase = null;
  cat.playTicks = 0;
  cat.playRounds = 0;
  cat.playTarget = null;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Somewhere safe worth carrying the cursor to, reachable without dragging it
// across a text area on the way.
function chooseCarryTarget(cat, ctx) {
  let fallback = null;
  for (let i = 0; i < CARRY_TRIES; i++) {
    const p = pickSafePoint(ctx.rand, ctx.workArea, ctx.avoid, ctx.half);
    if (!p)
      return null;                                  // nowhere safe at all
    if (segmentHitsAvoid(cat, p, ctx.avoid, ctx.half))
      continue;                                     // path crosses text
    if (dist(cat, p) >= TRIP_MIN)
      return p;
    fallback ??= p;
  }
  return fallback;
}

// Where the cursor rides while the cat has hold of it.
function pawPoint(cat, ctx, offset = PAW_OFFSET) {
  const p = {x: cat.x + offset.x, y: cat.y + offset.y};
  return isSafe(p, ctx.avoid, 0) ? p : nudgeToSafe(p, ctx.workArea, ctx.avoid, 0);
}

function phase(cat, next) {
  cat.playPhase = next;
  cat.playTicks = 0;
}

export function stepPlay(cat, ctx) {
  switch (cat.playPhase) {
    case 'approach': {
      if (dist(cat, ctx.cursor) <= GRAB_DIST) {
        phase(cat, 'pounce');
        return {target: null, anim: 'alert', pointer: null, done: false};
      }
      cat.playTicks++;
      return {target: ctx.cursor, anim: null, pointer: null, done: false};
    }

    case 'pounce': {
      cat.playTicks++;
      if (cat.playTicks > POUNCE_TICKS) {
        const target = chooseCarryTarget(cat, ctx);
        if (!target)
          return {target: null, anim: null, pointer: null, done: true};
        cat.playTarget = target;
        phase(cat, 'carry');
        return {target, anim: null, pointer: pawPoint(cat, ctx), done: false};
      }
      return {target: null, anim: 'scratch', pointer: null, done: false};
    }

    case 'carry': {
      cat.playTicks++;
      if (!cat.playTarget) {
        const target = chooseCarryTarget(cat, ctx);
        if (!target)
          return {target: null, anim: null, pointer: null, done: true};
        cat.playTarget = target;
      }
      if (dist(cat, cat.playTarget) <= ARRIVE_DIST) {
        cat.playTarget = null;
        phase(cat, 'paw');
        return {target: null, anim: 'scratch', pointer: pawPoint(cat, ctx), done: false};
      }
      return {
        target: cat.playTarget,
        anim: null,
        pointer: pawPoint(cat, ctx),
        done: false,
      };
    }

    case 'paw': {
      cat.playTicks++;
      // Swirl the cursor around the paws — visible play, and every move keeps
      // the idle timer pinned at zero.
      const angle = (cat.playTicks / 8) * Math.PI;
      const offset = {
        x: PAW_OFFSET.x + Math.cos(angle) * PAW_CIRCLE,
        y: PAW_OFFSET.y + Math.sin(angle) * PAW_CIRCLE,
      };
      if (cat.playTicks > PAW_TICKS) {
        cat.playRounds++;
        if (cat.playRounds % REST_EVERY === 0) {
          phase(cat, 'rest');
          return {target: null, anim: 'yawn', pointer: null, done: false};
        }
        const target = chooseCarryTarget(cat, ctx);
        if (!target)
          return {target: null, anim: null, pointer: null, done: true};
        cat.playTarget = target;
        phase(cat, 'carry');
        return {target, anim: null, pointer: pawPoint(cat, ctx), done: false};
      }
      return {
        target: null,
        anim: 'scratch',
        pointer: pawPoint(cat, ctx, offset),
        done: false,
      };
    }

    case 'rest': {
      cat.playTicks++;
      if (cat.playTicks > REST_TICKS) {
        const target = chooseCarryTarget(cat, ctx);
        if (!target)
          return {target: null, anim: null, pointer: null, done: true};
        cat.playTarget = target;
        phase(cat, 'carry');
        return {target, anim: null, pointer: pawPoint(cat, ctx), done: false};
      }
      // A twitch every few seconds: the cat is asleep, the machine is not.
      const twitch = cat.playTicks % REST_NUDGE === 0;
      const nudge = twitch
        ? {x: PAW_OFFSET.x + (cat.playTicks % 4 === 0 ? 2 : -2), y: PAW_OFFSET.y}
        : null;
      return {
        target: null,
        anim: cat.playTicks < 8 ? 'yawn' : 'sleep',
        pointer: nudge ? pawPoint(cat, ctx, nudge) : null,
        done: false,
      };
    }

    default:
      return {target: null, anim: null, pointer: null, done: true};
  }
}
