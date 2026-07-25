# Pixel Cat — Design Spec

**Date:** 2026-07-25
**Target:** Ubuntu 26.04 LTS, GNOME Shell 50.1, Wayland session
**Deliverable:** A GNOME Shell extension (`pixel-cat@jayesh`) — a classic Neko-style pixel cat that chases the cursor anywhere on screen, runs to where you type, taps its paws while you type, and does idle antics.

## Background

The cat is a revival of Neko/oneko (late-80s Japanese PCs → 1989 Mac → ~1990 X11 `oneko` → Neko95 on Windows). The classic `oneko` cannot work on modern Ubuntu: Wayland hides the global cursor position from ordinary apps and forbids apps from drawing at arbitrary screen coordinates, and Ubuntu 26.04 no longer ships a GNOME Xorg session. A GNOME Shell extension runs *inside* the compositor, which bypasses both restrictions legitimately. The "run to where you type" behavior exists in no known prior project.

## Architecture

Two layers, split deliberately so the cat can later be ported to Windows/macOS (see Portability):

### 1. Platform-agnostic behavior core (pure JavaScript, no GNOME imports)

- `core/stateMachine.js` — the cat's brain. Advances one step per tick (10 ticks/second, the original oneko rhythm). Pure function of (current state, inputs) → (new state, position, animation frame). No timers, no rendering, no platform APIs inside.
- `core/sprites.js` — sprite-sheet metadata: frame coordinates in the sheet for each animation (run × 8 directions, sit, alert, groom, scratch, yawn, sleep ×2, paw-tap), frame sequences and durations.

The core consumes a plain "inputs" object each tick:

```js
{
  cursor: {x, y},              // global cursor position
  caret:  {x, y} | null,       // where typing is happening, null if unknown
  typing: bool,                // a keystroke/text event happened recently (< 2 s)
  now:    tickCount
}
```

and returns `{x, y, frame}` for the renderer. This interface is the porting contract.

### 2. GNOME platform adapter (GJS, GNOME Shell 50)

- `extension.js` — lifecycle: `enable()` builds everything, `disable()` tears everything down (actor removed, every timer stopped, every signal disconnected — required for extensions.gnome.org review and clean toggling).
- `cat.js` — the on-screen actor. One 32×32 sprite scaled 2× (64×64 on screen), added to the shell's top chrome layer so it renders above all windows including fullscreen, and is input-transparent (never steals clicks). Renders by swapping the visible frame each animation tick.
- `cursorTracker.js` — reads `global.get_pointer()` on the 10 Hz tick. Inside the compositor this works everywhere on Wayland.
- `caretTracker.js` — typing detection and caret location via the accessibility bus (AT-SPI, `import Atspi from 'gi://Atspi'`). Listens for `object:text-changed:insert` and `object:text-caret-moved` events.

## Behavior (state machine)

Priority rule: **whatever the user touched last wins** — a keystroke pulls the cat to the caret; a later mouse move resumes the chase.

States and transitions:

- **CHASE** (classic): cursor moves > 48 px away from the cat → brief ALERT frame → run toward cursor at ~2.5 px per tick × scale, using the 8-direction run animations. Within ~40 px of the cursor → **SIT**.
- **TYPING**: typing events arrive → run to the caret position (same run animation). On arrival, play the paw-tap animation as long as typing events keep arriving. 2 s (20 ticks) after the last event → **SIT**.
- **SIT → idle antics**: after sitting still ~5 s → groom → after ~15 s more → scratch or yawn → **SLEEP** (2-frame loop). While idle for a long time (> 60 s), occasionally (about once every 30–60 s, pseudo-random) wander to a random on-screen point and sit again.
- Any cursor movement or typing event instantly exits SLEEP/idle back into CHASE or TYPING.

All thresholds above are constants at the top of `stateMachine.js`, not user settings (YAGNI — no prefs UI in v1).

## Typing / caret tracking (the hard part)

On Wayland, apps report caret coordinates relative to their own window (they don't know their screen position). The extension compensates from inside the compositor:

1. AT-SPI event arrives with the source accessible object.
2. Ask AT-SPI for the caret rectangle in **window** coordinates.
3. Find the focused `Meta.Window` in the shell, take its frame rectangle origin, and add the two → true global coordinates.

Fallbacks, in order:

1. Caret extents valid in window coords + focused window known → exact caret position.
2. Extents missing/zero (some terminals, Electron apps) → target the focused window's center; the cat still visibly reacts to typing.
3. AT-SPI unavailable or erroring → typing features silently disable; cursor chasing is unaffected.

Every AT-SPI call is wrapped in try/catch — a misbehaving app must never crash the shell. Rapid caret events are coalesced; the state machine only reads the latest value once per tick.

## Sprites

The classic 32×32 Neko sprite sheet (same public-domain art used by `oneko` and oneko.js; sheet layout copied from oneko.js). Bundled as one PNG; `core/sprites.js` maps names → sheet coordinates. The paw-tap animation reuses the two scratch-in-place frames (the classic sheet has no bongo pose); because animations are data, art can be swapped later without code changes.

## Error handling summary

- AT-SPI failure → degrade to cursor-only cat.
- Unknown caret → focused-window fallback.
- `disable()` → total teardown, no leaked timers/signals/actors.
- Multi-monitor: all coordinates are global; the cat crosses monitors freely. Screen-geometry changes (monitor plug/unplug) just re-clamp the cat's position on the next tick.

## Testing

- **Nested shell:** develop in `dbus-run-session -- gnome-shell --nested --wayland` so the real desktop never crashes during iteration.
- **Core unit tests:** the behavior core is pure JS with no GNOME imports, so it is testable with plain `node`: feed synthetic input sequences, assert state transitions (chase → catch → sit → sleep; typing pulls cat; last-input-wins).
- **Manual checklist on the real desktop:** chase/catch/sleep; typing in Text Editor, Firefox, and a terminal; idle antics; enable/disable cleanly via Extensions app; fullscreen video; two monitors if available.
- Shell logs via `journalctl -f /usr/bin/gnome-shell`.

## Portability (future Windows/macOS)

v1 ships Linux/GNOME only, but the split above is designed for porting:

- The **behavior core** (`core/`) is pure JavaScript with zero GNOME dependencies — it runs unchanged in Node, a browser, or an Electron/Tauri webview.
- A future Windows/macOS build wraps the same core in a different adapter: a transparent click-through always-on-top window (Electron/Tauri supports this on both OSes), cursor position from the OS API, typing/caret from Windows UI Automation / macOS Accessibility API.
- The porting contract is exactly the inputs/outputs object in Architecture §1: any platform that can supply `{cursor, caret, typing}` and draw `{x, y, frame}` gets the identical cat.
- Rule for all future work: **no GNOME/GJS import may ever be added under `core/`.**

## Out of scope (v1)

- Preferences UI, multiple cats, custom art picker, sounds, packaging for extensions.gnome.org (can follow later).
- Windows/macOS builds (architecture prepared, not built).

## Project layout

```
pixel-cat@jayesh/
  metadata.json            # shell-version ["50"]
  extension.js
  cat.js
  cursorTracker.js
  caretTracker.js
  core/
    stateMachine.js        # pure JS — portable
    sprites.js             # pure JS — portable
  sprites/oneko.png
tests/
  core.test.js             # node-runnable unit tests for the core
docs/superpowers/specs/    # this spec
```

## Errata (post-implementation, 2026-07-26)

Implementation deviations, all deliberate: SPEED is 16 px/tick (classic oneko
default) rather than "~2.5 px × scale"; a single 48 px radius serves as both
trigger and catch distance; the sprite sheet ships as the original `oneko.gif`
(GdkPixbuf loads GIFs) rather than PNG; there is no separate `cursorTracker.js`
— `global.get_pointer()` is one line in `extension.js`; the core tick inputs
are `{cursor, caret, typing, screen}` (no `now` field; the screen size rides
along each tick so monitor changes are handled). The "groom" idle animation is
realized with the sheet's scratch-self frames, as the classic sheet has no
separate groom pose. GNOME 50 API notes: chrome params are only
`{trackFullscreen, affectsStruts}` (click-through comes from `reactive:
false`), and sprite frames use `St.ImageContent`, not the removed
`Clutter.Image`. Typing events from apps other than the focused window are
ignored (pid match, accepting events when pids are unavailable).
