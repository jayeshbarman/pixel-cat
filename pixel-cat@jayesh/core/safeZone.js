// Pure geometry for "places the cat must not sit" — text fields, editors,
// terminals. No GNOME/GJS imports allowed under core/.
//
// Every rect is inflated by `pad` (the cat's half-size) so the cat's body,
// not just its centre point, stays clear of the text.

const SAMPLE_TRIES = 60;      // rejection-sampling attempts for a random spot
const RING_STEP = 24;         // ring spacing for the outward search
const RING_MAX = 12;          // how far out nudgeToSafe will look (12 × 24 px)
const RING_POINTS = 12;       // directions probed per ring

function inflated(rect, pad) {
  return {
    x: rect.x - pad,
    y: rect.y - pad,
    right: rect.x + rect.width + pad,
    bottom: rect.y + rect.height + pad,
  };
}

function inside(p, r) {
  return p.x >= r.x && p.x <= r.right && p.y >= r.y && p.y <= r.bottom;
}

// Is this point clear of every avoid rect?
export function isSafe(point, avoid, pad = 0) {
  if (!avoid || avoid.length === 0)
    return true;
  for (const rect of avoid) {
    if (inside(point, inflated(rect, pad)))
      return false;
  }
  return true;
}

// Does the straight walk from a to b cross any avoid rect?
// Slab method (Liang–Barsky style) per rect — exact, no sampling.
export function segmentHitsAvoid(a, b, avoid, pad = 0) {
  if (!avoid || avoid.length === 0)
    return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const rect of avoid) {
    const r = inflated(rect, pad);
    let t0 = 0;
    let t1 = 1;
    let crosses = true;
    const checks = [
      [-dx, a.x - r.x], [dx, r.right - a.x],
      [-dy, a.y - r.y], [dy, r.bottom - a.y],
    ];
    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) { crosses = false; break; }   // parallel and outside
        continue;
      }
      const t = q / p;
      if (p < 0) {
        if (t > t1) { crosses = false; break; }
        if (t > t0) t0 = t;
      } else {
        if (t < t0) { crosses = false; break; }
        if (t < t1) t1 = t;
      }
    }
    if (crosses)
      return true;
  }
  return false;
}

function clampToArea(p, workArea, pad) {
  return {
    x: Math.min(Math.max(p.x, workArea.x + pad), workArea.x + workArea.width - pad),
    y: Math.min(Math.max(p.y, workArea.y + pad), workArea.y + workArea.height - pad),
  };
}

// A random spot in the work area that is clear of the avoid rects, or null
// when the screen offers nowhere safe (caller should then not move at all).
export function pickSafePoint(rand, workArea, avoid, pad = 0) {
  const w = workArea.width - 2 * pad;
  const h = workArea.height - 2 * pad;
  if (w <= 0 || h <= 0)
    return null;
  for (let i = 0; i < SAMPLE_TRIES; i++) {
    const p = {
      x: workArea.x + pad + rand() * w,
      y: workArea.y + pad + rand() * h,
    };
    if (isSafe(p, avoid, pad))
      return p;
  }
  return null;
}

// The nearest safe spot to `point`, searched in widening rings.
// Returns the point unchanged when it is already safe, or null when nothing
// within the search radius is safe.
export function nudgeToSafe(point, workArea, avoid, pad = 0) {
  const start = clampToArea(point, workArea, pad);
  if (isSafe(start, avoid, pad))
    return start;
  for (let ring = 1; ring <= RING_MAX; ring++) {
    const radius = ring * RING_STEP;
    for (let i = 0; i < RING_POINTS; i++) {
      const angle = (i / RING_POINTS) * Math.PI * 2;
      const candidate = clampToArea({
        x: start.x + Math.cos(angle) * radius,
        y: start.y + Math.sin(angle) * radius,
      }, workArea, pad);
      if (isSafe(candidate, avoid, pad))
        return candidate;
    }
  }
  return null;
}
