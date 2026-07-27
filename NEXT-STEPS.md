# Next Steps: Verify v3 (cursor play, shy mode, panel menu)

**Setup is already done** — the extension is installed and enabled, typing
detection is on, the settings schema is compiled. To load the new version:
**log out and log back in** (Wayland cannot hot-reload extension code).

Remove any time: `gnome-extensions disable pixel-cat@jayesh` (or the cat's own
menu). Debug logs: `journalctl -f /usr/bin/gnome-shell`.

## What's new in v3

- **The cat button** in the top bar, next to network and battery.
- **Cursor play**: after 2 minutes away it fetches your cursor, carries it to
  blank space and plays with it, keeping the laptop awake. Stops the moment
  you touch anything.
- **Shy mode**: the cat stays ahead of your cursor and bolts if you chase it.
- The cat and the cursor it drags stay off text fields, editors and terminals.

## Test checklist

- [ ] **1. The menu** — click the cat icon in the top bar. Check every item is
  there: Cat enabled, Behaviour, Play with cursor when idle, Start playing
  after, Keep screen awake, Avoid text areas, Speed, Size, Come here, Take a
  nap. Submenu labels should show the current choice (e.g. "Speed: Normal").
- [ ] **2. The stop switch** — turn *Cat enabled* off: the cat vanishes at
  once. Turn it back on: it returns.
- [ ] **3. Size and speed** — set Size → Large and Speed → Zoomies; the cat
  should visibly grow and get faster straight away.
- [ ] **4. Cursor play** — leave the laptop completely alone for ~2 minutes
  (don't touch the mouse or keyboard). The cat should walk to the cursor,
  pounce, then carry it around blank areas, stopping to paw at it. To test
  faster, set *Start playing after* → 1 minute.
- [ ] **5. Letting go** — while it's playing, touch the touchpad or press a
  key: the cat must release the cursor instantly and leave it exactly where it
  is. Verify it does not snatch it back.
- [ ] **6. Keep awake** — with play running, the screen should not blank. Try
  *Keep screen awake* → Always if you want it held all the time.
- [ ] **7. Shy mode** — Behaviour → Stay ahead (shy). Move the mouse around:
  the cat should keep station in front of your pointer. Drive the pointer at
  it: it should bolt away. Corner it against a screen edge: it should slip
  along the edge rather than run into it.
- [ ] **8. Text safety** — open a text editor with a big document and let the
  cat play; it should never park itself or the cursor on the text. Same in a
  terminal.
- [ ] **9. Not while busy** — the cat must not grab the cursor while a
  fullscreen video is focused, while the Activities overview is open, or on
  the lock screen.
- [ ] **10. Clean disable** — turn the extension off in the Extensions app;
  `journalctl -f /usr/bin/gnome-shell` should show no pixel-cat errors, and
  re-enabling should bring everything back.

If anything misbehaves, note what you did and what the cat did instead.
