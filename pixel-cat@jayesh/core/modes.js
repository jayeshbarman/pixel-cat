// Pure maths for the "stay ahead (shy)" follow mode: the cat keeps station in
// front of the pointer and bolts if the pointer comes at it.
// No GNOME/GJS imports allowed under core/.
import {nudgeToSafe} from './safeZone.js';

export const LEAD_DIST = 140;      // how far in front of the pointer the cat waits
export const PERSONAL_SPACE = 70;  // pointer closer than this and the cat bolts
export const BOLT_DIST = 220;      // how far it dashes when startled
export const SETTLE_RADIUS = 30;   // close enough to the lead spot to sit down
export const BOLT_SPEED = 1.6;     // dash speed multiplier
export const JITTER = Math.PI / 3; // ±30° of playfulness in the escape angle

const VEL_SMOOTH = 0.35;           // EMA weight for new pointer motion
const MIN_VEL = 0.6;               // below this the pointer counts as still

function norm(v) {
  const len = Math.hypot(v.x, v.y);
  return len === 0 ? null : {x: v.x / len, y: v.y / len};
}

function rotate(v, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {x: v.x * c - v.y * s, y: v.x * s + v.y * c};
}

function clampToArea(p, wa, pad) {
  return {
    x: Math.min(Math.max(p.x, wa.x + pad), wa.x + wa.width - pad),
    y: Math.min(Math.max(p.y, wa.y + pad), wa.y + wa.height - pad),
  };
}

// Smooth the pointer's motion so the lead spot doesn't jitter, and remember
// the last real direction so the cat keeps facing that way when it stops.
export function updateVelocity(cat, cursor, moved) {
  const last = cat.lastCursor;
  if (moved && last) {
    cat.vel = {
      x: cat.vel.x * (1 - VEL_SMOOTH) + (cursor.x - last.x) * VEL_SMOOTH,
      y: cat.vel.y * (1 - VEL_SMOOTH) + (cursor.y - last.y) * VEL_SMOOTH,
    };
    if (Math.hypot(cat.vel.x, cat.vel.y) >= MIN_VEL)
      cat.leadDir = norm(cat.vel);
  }
  return cat.leadDir;
}

// Where the cat wants to wait: a lead-distance in front of the pointer, off
// any text area, inside the work area.
export function leadTarget(cat, cursor, workArea, avoid, half) {
  const dir = cat.leadDir ?? {x: 1, y: 0};      // default: look east
  const raw = clampToArea({
    x: cursor.x + dir.x * LEAD_DIST,
    y: cursor.y + dir.y * LEAD_DIST,
  }, workArea, half);
  return nudgeToSafe(raw, workArea, avoid, half) ?? raw;
}

// Where the cat runs when the pointer invades its personal space: away from
// the pointer, with a playful angle. If the wall is in the way it slides along
// the wall instead of charging back past the pointer.
export function boltTarget(cat, cursor, workArea, avoid, half, rand) {
  let away = norm({x: cat.x - cursor.x, y: cat.y - cursor.y}) ?? {x: 1, y: 0};
  away = rotate(away, (rand() - 0.5) * JITTER);

  const reach = dir => {
    const t = clampToArea({
      x: cat.x + dir.x * BOLT_DIST,
      y: cat.y + dir.y * BOLT_DIST,
    }, workArea, half);
    return {target: t, dist: Math.hypot(t.x - cat.x, t.y - cat.y)};
  };

  let best = reach(away);
  if (best.dist < BOLT_DIST / 2) {              // cornered — try sliding sideways
    for (const angle of [Math.PI / 2, -Math.PI / 2]) {
      const side = reach(rotate(away, angle));
      if (side.dist > best.dist)
        best = side;
    }
  }
  return nudgeToSafe(best.target, workArea, avoid, half) ?? best.target;
}
