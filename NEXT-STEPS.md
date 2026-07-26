# Next Steps: Verify v2 ("friendly" update)

**Setup is already done** — the extension is installed and enabled, typing
detection is on. To load the new version: **log out and log back in**
(Wayland cannot hot-reload extension code).

Remove any time: `gnome-extensions disable pixel-cat@jayesh` (or the
Extensions app). Debug logs: `journalctl -f /usr/bin/gnome-shell`.

## What changed in v2

- Idle life is now the same as the reel cat (oneko.js): random naps,
  self-scratching, wall-scratching at screen edges, startled pause on waking.
- Typing: the cat sits in ONE spot just ahead of your caret (in the blank
  space you haven't typed into yet) and taps its paws only while keys are
  actually going down.
- The cat can no longer enter the top bar or the dock.

## Test checklist

- [ ] **1. Chase** — move the mouse; a long-idle cat startles ("!!" pose for
  about half a second), then dashes, catches the cursor, sits.
- [ ] **2. Typing spot** — type a sentence at the END of a document in Text
  Editor: the cat sits ~90 px ahead of your caret ON the same line; your
  words stay fully visible; when the words get close it hops ahead. Now
  click into the MIDDLE of existing text and type: the cat hovers just
  above the caret instead (there's real text ahead, so it won't sit on it).
- [ ] **3. Typing mimicry** — type in bursts: paws tap exactly while you
  type, freeze the instant you pause, resume when you resume.
- [ ] **4. End of line** — type to the right edge of the window: the cat
  switches to hovering just above the caret instead.
- [ ] **5. Taskbar/dock exclusion** — drag the cursor into the top bar and
  along the dock: the cat presses against the work-area edge but never
  enters either.
- [ ] **6. Naps & antics** — leave it alone a few minutes: expect at least
  one nap (tired pose → curled-up sleep ~19 s) and some scratching; park the
  cursor so the cat sits near a screen edge and idle — eventually it
  scratches the "wall".
- [ ] **7. Last input wins** — move the mouse right after typing (cat
  chases), then type again mid-chase (cat diverts to the typing spot).
- [ ] **8. Disable/re-enable** — cat vanishes cleanly, journal shows no
  pixel-cat errors, re-enable brings it back.

If anything fails, note exactly what you did and what the cat did instead.
