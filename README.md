# Pixel Cat

A classic Neko pixel cat for the modern Ubuntu desktop (GNOME Shell 50,
Wayland). It chases your cursor anywhere on the desktop; when you type, it
runs once to the blank space just ahead of your caret, plants itself there,
and taps its paws in rhythm with your actual keystrokes. Left alone it lives
the classic oneko idle life: random naps (~19 s), self-scratching, scratching
at the screen edges, and the occasional stroll. It never walks onto the top
bar or the dock — all movement is confined to the desktop work area.

Leave the machine for a couple of minutes and the cat fetches your mouse
cursor, carries it off to a blank patch of screen and plays with it — which
keeps the laptop awake. Touch the mouse, touchpad or any key and it lets go
instantly. A cat button in the top bar (next to network and battery) holds the
stop switch and the settings: chase or shy mode, play delay, keep-awake, text
avoidance, speed and size.

## Install

```bash
ln -sfn "$PWD/pixel-cat@jayesh" ~/.local/share/gnome-shell/extensions/pixel-cat@jayesh
gsettings set org.gnome.desktop.interface toolkit-accessibility true
glib-compile-schemas "pixel-cat@jayesh/schemas/"   # after changing settings keys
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
imports — the cat's entire brain. A port supplies, every 100 ms,
`{cursor: {x,y}, caret: anchor|null, typing: bool, screen: {x,y,width,height}}`
to `tick()` (screen = the work area: desktop minus taskbars), and draws the
returned `{x, y, frame}` in a transparent click-through always-on-top window
(Electron/Tauri can do this on both Windows and macOS; cursor from the OS
API, caret from UI Automation / the macOS Accessibility API). The typing
anchor comes from `core/anchor.js`: feed `chooseTypingAnchor(prev, caret,
workArea)` a caret shaped `{x, y, height, win: {x,y,width,height}}` (line-top
coordinates plus the focused window frame). Never add a `gi://` import under
`core/`.

## Credits

Sprite art: the classic Neko cat (Naoshi Watanabe / Kenji Gotoh, 1980s),
as distributed by [oneko.js](https://github.com/adryd325/oneko.js).
