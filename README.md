# Pixel Cat

A classic Neko pixel cat for the modern Ubuntu desktop (GNOME Shell 50,
Wayland). It chases your cursor anywhere on screen, runs to wherever you
type and taps its paws, and when you leave it alone it grooms, yawns,
wanders, and sleeps.

## Install

```bash
ln -sfn "$PWD/pixel-cat@jayesh" ~/.local/share/gnome-shell/extensions/pixel-cat@jayesh
gsettings set org.gnome.desktop.interface toolkit-accessibility true
# Log out and back in (Wayland can't hot-load extensions), then:
gnome-extensions enable pixel-cat@jayesh
```

Disable any time with `gnome-extensions disable pixel-cat@jayesh` or the
Extensions app.

## Development

- `npm test` — unit tests for the behavior core (plain Node, no GNOME needed).
- `dbus-run-session -- gnome-shell --nested --wayland` — try the cat in a
  nested shell without risking your session.
- Debug logs: `journalctl -f /usr/bin/gnome-shell`.

## Porting (Windows/macOS)

Everything under `pixel-cat@jayesh/core/` is pure JavaScript with no GNOME
imports — the cat's entire brain. A port only needs to supply, every 100 ms,
`{cursor: {x,y}, caret: {x,y}|null, typing: bool, screen: {width,height}}`
to `tick()`, and draw the returned `{x, y, frame}` in a transparent
click-through always-on-top window (Electron/Tauri can do this on both
Windows and macOS; cursor from the OS API, caret from UI Automation /
the macOS Accessibility API). Never add a `gi://` import under `core/`.

## Credits

Sprite art: the classic Neko cat (Naoshi Watanabe / Kenji Gotoh, 1980s),
as distributed by [oneko.js](https://github.com/adryd325/oneko.js).
