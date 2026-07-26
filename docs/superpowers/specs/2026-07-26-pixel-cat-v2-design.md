# Pixel Cat v2 — Friendly Idle, Typing Mimicry, Work-Area Confinement

**Date:** 2026-07-26 · Builds on `2026-07-25-pixel-cat-design.md` (v1, shipped).
**User asks:** make it friendly like the reel cat (oneko.js); while typing the cat stays in ONE place and mimics the typing; keep/emphasize sleeping; never enter the taskbar/dock; auto-detect blank space and sit to the side of the text.

## 1. Friendly idle — faithful port of oneko.js's idle system

Verified against oneko.js source (adryd325, 279 lines). Replaces v1's fixed
ladder (sit → scratch → yawn → sleep) with the reel cat's organic model:

- While idle, each tick has a 1/200 chance (once `idleTicks > 10`) of starting
  ONE random idle animation, picked from: **nap** ("tired" pose 8 ticks → the
  2-frame sleeping loop until tick 192, then wake to sit) and **scratch-self**
  (3 frames at 10 fps for 10 ticks) — plus **wall-scratching** variants
  (N/S/E/W frames from the classic sheet) offered only when the cat is within
  32 px of that work-area edge.
- Naps are common and long (~19 s) — the sleeping the user loves happens more.
- **Alert countdown** (reel behavior): waking from idle shows the "!!" frame
  for `min(idleTicks, 7) − 1` ticks before the dash, so a long-idle cat looks
  properly startled instead of instantly sprinting.
- v1's wander (idle > 60 s → stroll to a random spot) is kept, targeting only
  points inside the work area.

## 2. Typing = Bongo-cat mimicry in one spot

- On typing, the cat runs ONCE to an **anchor** and stays planted there.
- While planted: a tick that carried a keystroke shows the next paw-tap frame;
  a tick without one shows the sit frame (paws up). The cat visibly types
  when — and only when — the user types. 2 s after the last keystroke it
  returns to normal idle life.
- The cat lands EXACTLY on the anchor (v1.1's settle rule, kept).

## 3. Blank-space anchor ("stay on the side")

Chosen by the user: **ahead of the caret on the same line** — the space to the
right of the caret is text the user hasn't written yet, so it is blank by
construction. Rules (pure module `core/anchor.js`, unit-tested):

- Anchor = caret.x + 90 px, vertically seated on the line (cat center at
  line-top + line-height, so its body overlaps the current blank remainder and
  the still-empty next line, not the written line above).
- The anchor is STABLE: it does not move as the caret advances, until the
  caret gets within 48 px — then the cat hops another 90 px ahead.
- New line (caret line-top moved by more than half a line height) → new anchor.
- Less than 40 px of window left to the right → fall back to hovering just
  above the caret (v1.1 behavior).
- Anchor is always clamped into the work area.
- Caret unknown (AT-SPI fallback) → anchor ahead of the focused window's
  center, same rules.

## 4. Work-area confinement ("not into the taskbar/dock")

Every position the cat can occupy — chasing, typing anchor, wandering,
clamping — is constrained to GNOME's **work area** for the monitor the cat is
on (`Main.layoutManager.getWorkAreaForMonitor`), which excludes the top bar,
the Ubuntu dock, and any other struts. The core's `inputs.screen` changes from
`{width, height}` to a rect `{x, y, width, height}`; the adapter recomputes it
every tick (handles monitor/dock changes live).

## 5. Interfaces (porting contract update)

- `inputs.screen` is now the work-area rect `{x, y, width, height}`.
- `inputs.caret` is now the ANCHOR target (adapter-computed), not the raw
  caret; `inputs.typing` stays edge-triggered per tick.
- `caretTracker.caret` becomes `{x, y, height, win: {x, y, width, height}}`
  (line-top coordinates + focused window frame); `core/anchor.js` turns that
  into the anchor. Both stay pure/portable: a Windows/macOS port feeds the
  same shapes from UI Automation / AX APIs.
- New core constants: `IDLE_ANIM_MIN`, `IDLE_ANIM_CHANCE`, `NAP_TIRED_TICKS`,
  `NAP_END_TICK`, `SCRATCH_TICKS`, `ALERT_MAX`, `AHEAD_GAP`, `REANCHOR_GAP`.
  Removed: `SCRATCH_START/END`, `YAWN_START`, `SLEEP_START` (ladder is gone).

## Out of scope

Sounds, prefs UI, multi-cat, per-app disable list. Unchanged: sprites source,
UUID, tick rate, disable() teardown contract, AT-SPI safety rules.

## v2.1 — adversarial review fixes (2026-07-26)

A 30-agent review (5 lenses, refutation pass: 25 raw → 18 confirmed) drove
these changes, all unit- and live-tested:

- **Chase target is clamped before the distance test** — a pointer parked in
  the top bar/dock previously made the cat run in place forever; it now
  settles at the nearest reachable point and resumes idle life.
- **Blank space is detected, not assumed** — caretTracker reports `eob`
  (caret at end of the widget's text). Only then does the cat sit ahead on
  the line (top edge level with the line top, so the line above stays
  visible); mid-text edits hover above the caret instead.
- **Keystroke fidelity** — deletes count as typing; inserts longer than 2
  chars (paste/app output) and event floods (>12/s) are muted for 500 ms, so
  a terminal streaming build output no longer makes the cat "type by itself".
- **Multi-monitor** — the binding work area follows the typing anchor or the
  chased pointer, so the cat migrates monitors instead of being trapped on
  its spawn monitor; zero-monitor transitions guarded via a cached work area.
- **Naps are sacred** — the wander lottery is gated off during antics (it
  previously aborted ~38% of deep-idle naps).
- Idle path re-clamps each tick (work-area changes can't strand the cat in a
  dock); paw-tap alternates paws per keystroke (was stuck on one frame);
  focused-app pid check now runs after the burst throttle (no sync D-Bus on
  random clicks); cat size (`half`) is a core parameter instead of a baked-in
  GNOME constant; the anchor session glue is pure (`nextAnchor`) and tested.
