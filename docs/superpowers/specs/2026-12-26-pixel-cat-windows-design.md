# Pixel Cat for Windows — Design

**Date:** 2026-12-26
**Status:** Approved in conversation ("go ahead", talking part included)

## Intent

Run the Pixel Cat that exists today on Windows 10/11 (x64). Same behaviour,
same settings, same talking part. **No new features.** Where Windows forces a
difference it is listed under "Forced differences"; nothing else may differ.

## Goals

- Every behaviour in `extension.js` and every item in `indicator.js` works on
  Windows: chase, shy mode, typing paws, naps and scratches, cursor play,
  keep-awake, text avoidance, speed, size, come here, nap, talk, confirm
  before tools, new chat.
- `pixel-cat@jayesh/core/` is used as it is. One copy, shared by both systems.
- A folder/zip the user can copy to a Windows PC and run without installing
  anything else.

## Non-goals

macOS; an installer or auto-update; code signing; the v5 local model;
notifications; a "start with Windows" switch (documented by hand instead).

## Anti-goals

- Forking the behaviour core.
- Changing any Linux file (exception: the broken `npm test` line in the root
  `package.json`).
- Recording or transmitting *which* keys are pressed. Only "a typing key was
  pressed" ever leaves the helper.
- A stuck foreign app freezing the cat, or the cat slowing down typing.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Electron + small native helper (picked)** | Reuses the core and the Node agent unchanged. Large download. |
| Tauri | Smaller, but the agent needs Node bundled anyway, so most of the saving goes. |
| Native C#/Rust rewrite | Smallest, but re-implements 130 tests' worth of behaviour. |

## Parts

```
windows/
  src/main.js          Electron entry: creates everything, owns the 100 ms timer
  src/controller.js    extension.js without GNOME: pure logic, injected parts
  src/settings.js      the gschema's keys, defaults and ranges, kept in a JSON file
  src/menu.js          the tray menu as data (pure), mirrors indicator.js
  src/pointer.js       pointerDriver.js over the helper, using core/inputWatch.js
  src/helperLink.js    starts pixel-cat-helper.exe, JSON lines, restarts it
  src/windows.js       the four windows: cat, bubble, talk, setup
  src/keys.js          the cat's API keys, encrypted by Windows (safeStorage)
  src/agentLink.js     agentLink.js over process messages instead of D-Bus
  src/agent/           the agent process: agent/*.js with a Windows entry
  src/ui/              the pages shown in those windows
  helper/              Rust: pixel-cat-helper.exe
  scripts/             build.sh and package.mjs
```

**Windows on screen.** The cat and its bubble are two small transparent,
frameless, always-on-top windows that never take focus and let clicks through.
The bubble catches clicks only while it asks a question.

**Coordinates.** The core works in Electron's DIPs. The helper works in physical
pixels. Conversion happens in one place, on the Electron side of the helper link.

**The helper** is a separate process so a foreign app that hangs during an
accessibility call can only stall the helper. It:

- hears the keyboard and mouse buttons through Raw Input, which observes and
  cannot delay typing;
- on a typing key (no Ctrl/Alt/Win; AltGr allowed) finds the text caret:
  `GetGUIThreadInfo`, then the accessibility caret (`OBJID_CARET`), then UI
  Automation, then the window's centre. If the focused thing isn't text at all
  (a game, a button) it reports nothing, so the cat ignores it, as on Linux;
- moves the pointer and confirms each move;
- reports whether the foreground window is fullscreen;
- lists text areas with the Linux limits: 6 windows, depth 8, 400 nodes,
  60 rects, and "a window I can't inspect is entirely off limits".

**The agent** is the existing `agent/` code (mind, brain, budget, permissions,
persona, config) in an Electron utility process. Only its entry point, transport
and key storage are new. Settings live in `%APPDATA%\Pixel Cat\`.

## Forced differences

| Linux | Windows | Why |
|---|---|---|
| Super+K | Ctrl+Alt+K | Win+K is Windows' Cast |
| Talk box inside the menu | Its own small window near the tray | Tray menus can't hold a text field |
| `npm run brain`, `npm run mcp` | A setup window, plus `mcp.json` opened in Notepad | No terminal or Node on the PC |
| GNOME keyring | Encrypted with the Windows account (DPAPI) | No GNOME keyring |
| `ANTHROPIC_API_KEY` beats the saved key | Only the saved key counts | There it comes from the cat's own `agent.env`; here every program sees a developer's own variable |
| Switched off in the Extensions app | "Quit" in the tray menu | An app needs a way to close |
| Moving the pointer keeps the PC awake by itself | Only the keep-awake setting does | `SetCursorPos` isn't user input |

## Verification

On this laptop: unit tests for the logic; the real app under a virtual display;
the helper under Wine. **Not provable here:** caret tracking in real Windows
apps, click-through, mixed display scaling and SmartScreen. Those are in
`windows/CHECKLIST.md` for a real PC, and nothing may claim they work until
someone has run it.
