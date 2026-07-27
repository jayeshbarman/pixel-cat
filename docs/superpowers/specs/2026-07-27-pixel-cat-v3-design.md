# Pixel Cat v3 — Cursor Play, Shy Mode, Safe Zones, Panel Menu

**Date:** 2026-07-27 · Builds on v2.1 (`2026-07-26-pixel-cat-v2-design.md`, shipped).
**Target:** Ubuntu 26.04, GNOME Shell 50.1, Wayland.

**User asks:**
1. After ~2 minutes away, the cat fetches the real mouse cursor and plays with it
   (dragging it around) so the laptop never sleeps; it stops the instant the user
   touches the mouse or touchpad.
2. A second follow mode: the cat stays *ahead* of the cursor and bolts the other
   way if the cursor comes at it. Both modes selectable.
3. The cat (and the dragged cursor) must never sit on writable/text places.
4. A panel indicator beside network/battery with a stop button and other
   customisations.

**Decisions taken with the user:** play style = *fetch & drag*; play area = *anywhere
except text areas*; keep-awake = *cursor motion **and** a formal session inhibitor*.

## 0. Verified platform facts (measured on this laptop)

- A virtual-device pointer move resets GNOME's idle timer: `get_idletime()` went
  14 653 ms → 10 ms immediately after `notify_absolute_motion`. Cursor play
  therefore genuinely prevents idle sleep.
- Consequence: `get_idletime()` **cannot** be used to detect "the user came back",
  because the cat's own play resets it. Real-input detection must be independent
  (§4).
- `Clutter.EventFlags` includes `flag_synthetic`; `PanelMenu.Button` +
  `Main.panel.addToStatusArea`, `PopupSwitchMenuItem`, `PopupSubMenuMenuItem`,
  `Extension.getSettings()`, and `org.gnome.SessionManager.Inhibit`
  (`InhibitFlags.IDLE|SUSPEND`) all exist in GNOME Shell 50.1.

## 1. Architecture

The v2 split holds: a portable pure-JS brain under `core/` (no `gi://` imports,
ever) plus a thin GNOME adapter. v3 adds behaviour to the brain and actuation to
the adapter.

**New pure modules**

- `core/safeZone.js` — geometry over "avoid rectangles": `isSafe`,
  `segmentHitsAvoid`, `pickSafePoint`, `nudgeToSafe`.
- `core/play.js` — the fetch-and-drag sub-state-machine (phases, cursor coupling).
- `core/modes.js` — follow-mode maths: pointer-velocity EMA, lead point, bolt
  vector with wall-slide.
- `core/inputWatch.js` — telling the human's hand from the cat's paw (§4).

**New adapter modules**

- `pointerDriver.js` — owns the virtual pointer device; commands motion, tracks
  what it commanded, and reports real user input.
- `textZones.js` — AT-SPI scan producing avoid-rects for editable text.
- `awake.js` — session inhibitor (idle + suspend) with guaranteed release.
- `indicator.js` — panel button, menu, and settings plumbing.
- `schemas/org.gnome.shell.extensions.pixel-cat.gschema.xml` (+ compiled
  `gschemas.compiled`).

`extension.js` stays the wiring layer: gather inputs → `tick()` → draw the cat →
actuate the cursor.

## 2. Core contract changes (porting contract)

`tick(cat, inputs)` inputs gain:

| field | meaning |
|---|---|
| `pointerMoved` | real user pointer motion this tick. Optional; when absent the core falls back to its v2 position-delta test, so simple ports still work. |
| `userInput` | real user input of any kind (motion, key, button, scroll, touch). Ends play, wakes the cat. |
| `mode` | `'chase'` (default) or `'ahead'`. |
| `playAllowed` | adapter's verdict that play is permitted right now (§4 guards). |
| `playAfter` | ticks of absence before play starts (settings; default 1200 = 2 min). |
| `avoid` | array of no-go rects `{x, y, width, height}` (§5). |
| `speed` | multiplier on run speed (0.6 / 1.0 / 1.6). |

`cat` gains: `half` (already in v2.1), `awayTicks`, `playPhase`, `playTicks`,
`playRounds`, `playTarget`, `leadDir`, `vel`, and one output field:

- **`cat.pointerTarget`** — `{x, y}` the core wants the real cursor moved to this
  tick, or `null` for "don't touch the cursor". This is the only channel by which
  the brain actuates the pointer; a port supplies its own actuator.

## 3. Cursor play (fetch & drag)

Entry: `playAllowed && cat.awayTicks >= playAfter && a safe point exists`.
`awayTicks` counts ticks with no `userInput` (the cat's own cursor moves never
count — §4).

Phases (`core/play.js`, pure):

1. **approach** — run to the cursor; ends within 20 px. Cursor untouched.
2. **pounce** — 5 ticks of the alert/scratch frames, still not touching it.
3. **carry** — pick a safe destination whose straight path does not cross an
   avoid rect (up to 12 attempts); walk there. Each tick
   `pointerTarget = catPosition + pawOffset`, clamped to the work area and to
   safety — the cursor is dragged along at the cat's paws.
4. **paw** — at the destination, play in place for ~2.5 s: the cursor is nudged
   in a small circle (radius 10 px) around the paw point, scratch frames playing.
5. Loop to **carry**. Every 4th round the cat takes a **rest**: it curls up next
   to the cursor for ~15 s, twitching the cursor 2 px every 5 s so the idle timer
   keeps resetting even while it naps.

Exit: any `userInput` → alert frame for one tick, `pointerTarget = null`
(the cursor is released exactly where it is), normal behaviour resumes.
If no safe destination can be found, the cat does **not** play — it naps instead.

## 4. Real-input detection and play guards

Two independent detectors, because the idle timer is unusable (§0):

1. **Expectation check** — we always know where the pointer *should* be: either
   we put it there, or we deliberately left it alone. More than 3 px away means
   a hand moved it. Crucially this must stay armed on **every** tick of a play
   session, including the approach and rest phases where the cat holds the
   cursor without moving it — a first implementation only armed it while
   actively dragging, and a live test caught the cat snatching the cursor back
   from a user who had nudged it during a nap.
2. **Event check** — a `captured-event` observer on `global.stage` flags key
   presses, buttons, scrolls and touches. The cat never synthesises any of
   those, so they are unambiguously the user.

**Measured correction to the original design:** virtual-device events do *not*
carry `Clutter.EventFlags.FLAG_SYNTHETIC` — a probe showed `flags === 0`,
identical to real hardware. Motion events therefore cannot distinguish the cat
from the user, and detector 1 is the only thing standing between the two. That
decision logic lives in `core/inputWatch.js` (pure and unit-tested) rather than
in the GJS layer, because a Windows/macOS port faces the identical problem.

Either detector fires → `userInput = true` for that tick. Reaction is within one
tick (100 ms).

The adapter refuses to drive the pointer at all (`playAllowed = false`) when:
play is disabled in settings; the overview is visible; a modal grab is active;
the session is locked or not in the normal user mode; or the focused window is
fullscreen (so the cat can never interfere with a video). The cat **never**
synthesises clicks, scrolls or key events — motion only.

## 5. Safe zones (never on writable places)

`textZones.js` walks the accessible tree of on-screen windows via AT-SPI and
collects screen rects of components whose role is editable text, entry, terminal,
document text or password text. Bounded work: depth ≤ 8, ≤ 400 nodes and ≤ 60
rects per scan, cached for 5 s, every call wrapped in try/catch. If a window
cannot be scanned (some Electron/Java apps), its **entire frame** becomes an
avoid rect — conservative by design. Disabled by the *Avoid text areas* switch.

`core/safeZone.js` consumes those rects (inflated by the cat's half-size) for:
play destinations and the dragged cursor, the resting spot in ahead mode, and
wander targets. `nudgeToSafe` searches outward in rings for the nearest safe
point; if nothing is safe within the search radius the caller keeps its original
point rather than teleporting the cat somewhere absurd — except in play, where
"no safe spot" cancels play entirely.

Typing behaviour (v2.1 anchor rules) is unchanged and already text-aware.

## 6. Ahead mode (shy cat)

- Pointer velocity is an exponential moving average over recent ticks.
- **Lead point** = pointer + `normalize(velocity) × 140 px`; when the pointer is
  still, the last direction is kept. The point is nudged to safety, then the cat
  runs to it and sits once within 30 px, facing the pointer.
- **Bolt** — if the pointer comes within 70 px, the cat dashes ~220 px away along
  the escape vector (away from the pointer, rotated ±30° at random for
  playfulness) at 1.6× speed, showing the alert frame on the first tick.
- **Cornered** — if clamping the escape target to the work area leaves less than
  half the bolt distance, the escape direction is rotated 90° (both signs tried)
  so the cat slides along the wall instead of running into it.

Chase mode is v2.1's behaviour, untouched.

## 7. Panel indicator

`PanelMenu.Button` added to the status area as `pixel-cat`, positioned next to the
system indicators. Its icon is the cat's own sit sprite (reusing the existing
frame loader — no new art), dimmed when the cat is paused.

Menu:

- **Cat enabled** (switch) — the stop button: actor hidden, tick timer stopped,
  pointer released, inhibitor dropped.
- **Behaviour** (submenu) — Chase cursor · Stay ahead (shy).
- **Play with cursor when idle** (switch).
- **Start playing after** (submenu) — 1 / 2 / 5 / 10 minutes.
- **Keep screen awake** (submenu) — Off · While playing (inhibitor held only
  during a play session) · Always (inhibitor held whenever the cat is enabled).
- **Avoid text areas** (switch).
- **Speed** (submenu) — Calm · Normal · Zoomies.
- **Size** (submenu) — Small (1×) · Medium (2×) · Large (3×).
- **Come here** — the cat runs to the pointer immediately.
- **Take a nap** — forces the sleeping animation.

All state lives in GSettings
(`org.gnome.shell.extensions.pixel-cat`), so it survives logout. Keys:
`enabled` (b), `mode` (s), `play-enabled` (b), `play-idle-delay` (i, seconds),
`keep-awake` (s: off|playing|always), `avoid-text` (b), `speed` (s), `size` (i).
Settings changes apply live; changing `size` rebuilds the sprite actor at the new
scale and sets `cat.half = 16 × size`.

## 8. Error handling

- Every AT-SPI call wrapped; a failing app degrades to "treat window as unsafe".
- Inhibitor calls are async and failure-tolerant; the cookie is always released
  in `disable()` and on the last play exit.
- `pointerDriver.destroy()` disconnects the capture handler and drops the virtual
  device; `disable()` releases the pointer, the inhibitor, the indicator, the
  timer and the actor.
- A throw inside a tick is caught and logged without killing the loop (v2.1).

## 9. Testing

- **Pure unit tests (Node):** safe-zone geometry (inside/outside, inflation,
  segment-crossing, ring search, no-safe-point); play phase progression and
  cursor coupling; play cancels when no safe spot; play ends on `userInput` and
  releases the cursor; ahead-mode leading, bolting, and wall-slide when cornered;
  chase-mode regression (v2.1 tests keep passing).
- **Live headless-shell e2e:** with `play-idle-delay` lowered, assert the real
  pointer position changes over time (cat dragging it) and `get_idletime()` stays
  low; then inject a real motion and assert the pointer stops being driven;
  assert `Main.panel.statusArea['pixel-cat']` exists; toggle `enabled` off via
  gsettings and assert the cat actor disappears.
- Syntax check (`node --check`) on every GJS file; schema compiles.

## 10. Out of scope

Sounds, click synthesis, multiple cats, custom art picker, per-app rules,
extensions.gnome.org packaging. Unchanged: sprite art, UUID, 100 ms tick,
teardown contract, AT-SPI safety rules, typing/anchor behaviour.
