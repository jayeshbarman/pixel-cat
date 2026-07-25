# Next Steps: Real-Session Testing

**Good news:** The extension is already installed via symlink and enabled in GNOME settings. Typing detection (accessibility) has been switched on. All you need to do is complete setup and test.

## Setup (one-time)

1. **Log out and log back in.** Wayland cannot hot-load GNOME Shell extensions—you must restart your session. After logging back in, the cat should appear.

2. If the cat doesn't appear, enable it manually:
   ```bash
   gnome-extensions enable pixel-cat@jayesh
   ```

3. (Optional) To **remove** the extension later, run:
   ```bash
   gnome-extensions disable pixel-cat@jayesh
   ```
   Or use the Extensions app in GNOME Settings.

4. **Debug logs** are available via:
   ```bash
   journalctl -f /usr/bin/gnome-shell
   ```

## Test Checklist

Walk through these 8 tests to verify the cat works as expected. Log or record any failures; do not mark complete with open issues.

- [ ] **1. Cursor chase across full screen**
  Cat chases the cursor across the whole screen and over every window. When you catch it, it sits → grooms → yawns → sleeps.

- [ ] **2. Typing in GNOME Text Editor**
  Open Text Editor, start typing. Cat runs to the caret and paw-taps. After you stop typing, it stops within 2 seconds.

- [ ] **3. Typing in Firefox**
  Click the URL bar or a text field in Firefox and type. Cat runs to the caret (or at worst, to the window if caret detection fails gracefully per fallback spec).

- [ ] **4. Typing in terminal**
  Open a terminal and type a command. Cat reacts; exact caret tracking is optional per fallback spec, but it should at least run to the window.

- [ ] **5. Idle wandering**
  Leave the cat alone for 1–2 minutes without moving the cursor or typing. It should wander somewhere and settle (groom, yawn, sleep).

- [ ] **6. Chase resumes after typing**
  While idle or after typing, move the mouse. Chase resumes immediately; last input (cursor or caret) wins.

- [ ] **7. Disable and re-enable**
  Run `gnome-extensions disable pixel-cat@jayesh`. Cat vanishes. Check `journalctl -f /usr/bin/gnome-shell` for any errors (should be none). Re-enable and cat reappears.

- [ ] **8. Fullscreen video overlay**
  Play a video in fullscreen (e.g., in Firefox or VLC). Cat remains visible on top of the video.

## If you find issues

Record them as new tasks in the project. Do not consider this step complete if any checklist items fail.

Good luck!
