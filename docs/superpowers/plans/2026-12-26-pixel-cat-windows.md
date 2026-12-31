# Pixel Cat for Windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run today's Pixel Cat, talking part included, on Windows 10/11 x64.

**Architecture:** An Electron app in `windows/` drives the unchanged `pixel-cat@jayesh/core/`. A Rust helper process does the Win32 work and speaks JSON lines. The existing `agent/` modules run in an Electron utility process.

**Tech Stack:** Electron, `@electron/packager`, Rust with the `windows` crate (target `x86_64-pc-windows-gnu`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-26-pixel-cat-windows-design.md`

## Global Constraints

- No new features. Labels, defaults and ranges are copied from `indicator.js` and the gschema.
- Linux files are not modified, except the `test` script in the root `package.json`.
- `core/` is imported from `pixel-cat@jayesh/core/`; never copied in source, only staged when packaging.
- The helper never outputs which key was pressed.
- The core sees DIPs; the helper sees physical pixels; conversion happens only on the Electron side of the helper link.
- Nothing is committed unless the user asks. Each task ends with its tests passing instead.

## Review Focus

1. **Fractional scaling (125%/150%):** the cat's own pointer moves must not be mistaken for the human's hand. → Task 2
2. **The helper is missing, blocked by antivirus, or crashes:** the cat still chases, naps and talks; only typing, play and text avoidance stop. → Task 2
3. **Keys pressed in a game or on a button:** not typing; the cat doesn't run there. → Task 3
4. **Environment variables in odd case (`anthropic_api_key`):** Windows names ignore case, so the agent's scrub must too. → Task 5
5. **A corrupt or hand-edited settings file:** falls back to defaults per key, never crashes. → Task 1

---

### Task 1: Settings, controller and menu (pure logic)

**Files:** Create `windows/src/{settings,controller,menu}.js`; Test `tests/windows-{settings,controller,menu}.test.js`; Modify root `package.json` (`"test": "node --test \"tests/*.test.js\""`).

**Interfaces — Produces:**
- `new Settings(file)`: `get(key)`, `set(key, value)`, `onChange(fn(key))`. Keys and defaults: `enabled` true, `mode` 'chase', `play-enabled` true, `play-idle-delay` 120 (30–3600), `keep-awake` 'playing', `avoid-text` true, `speed` 'normal', `size` 2 (1–3), `talk-shortcut` 'Control+Alt+K'.
- `new CatController({settings, screen, actor, bubble, pointer, tracker, zones, awake, agent, panel, now, state})` with `start()`, `tick()`, `comeHere()`, `takeNap()`, `talk(text)`, `newChat()`, `answer(id, choice)`, `agentChanged()`, `onSay`, `onConfirm`, `onSettled`, `destroy()`.
  - `screen`: `cursor() → {x,y}`, `displays() → [{bounds, workArea, primary}]`
  - `state`: `{locked, fullscreen}`
- `menuModel(settings, {asking, shortcut}) → [{type, label, ...}]`

- [ ] Write failing tests: defaults and per-key fallback for a corrupt file; out-of-range values refused; cat chases the cursor; the enabled switch hides everything and answers open questions 'deny'; a confirm summons the cat to 56 px below the pointer; the bubble hides while typing; no play while locked, fullscreen or `play-enabled` is off; keep-awake follows off/playing/always; the cat follows the pointer to a second display; no displays at all keeps the last work area; menu labels match `indicator.js`.
- [ ] Run `npm test`; expect the new files to fail on missing modules.
- [ ] Implement by porting `extension.js` and `indicator.js` method for method.
- [ ] Run `npm test`; expect all to pass, old 130 included.

### Task 2: Helper link and pointer

**Files:** Create `windows/src/{helperLink,pointer}.js`; Test `tests/windows-helper.test.js`.

**Interfaces — Consumes:** `core/inputWatch.js`. **Produces:**
- Helper → app, one JSON object per line: `{t:'ready'}`, `{t:'input'}`, `{t:'typed', caret:{x,y,height,eob?,win}}`, `{t:'moved', id, x, y}`, `{t:'state', fullscreen}`, `{t:'zones', rects:[{x,y,width,height}]}`
- App → helper: `{cmd:'move', id, x, y}`, `{cmd:'zones'}`
- `new HelperLink({start, toDip, toPhysical, rectToDip})`: `available`, `fullscreen`, `consumeTyping()`, `caret`, `rects`, `invalidate()`, `move(point, done)`, `onInput`
- `new PointerDriver(link)`: same methods as `pointerDriver.js`

- [ ] Write failing tests: lines split across chunks parse; junk lines are ignored; at 150% scaling a full carry is never seen as human; a late move confirmation is not seen as human; a real 10 px nudge is; a dead helper gives `available` false, no typing and no rects, and is restarted with growing delays; zones are asked for at most every 5 s.
- [ ] Implement; run `npm test`; expect pass.

### Task 3: The Rust helper

**Files:** Create `windows/helper/{Cargo.toml,src/main.rs,src/keys.rs,src/proto.rs,src/input.rs,src/caret.rs,src/zones.rs,src/win.rs}`, `windows/scripts/build-helper.sh`.

**Interfaces — Consumes:** the Task 2 protocol. `keys.rs` and `proto.rs` are plain Rust so `cargo test` runs on Linux.

- [ ] Write failing Rust tests: letters, digits, space, Enter, Backspace, Delete, OEM keys and VK_PACKET are typing; arrows, F-keys and modifiers are not; Ctrl+C, Alt+F and Win+E are not; AltGr+E is.
- [ ] Implement; `cargo test` passes on Linux; `build-helper.sh` produces a PE32+ exe.
- [ ] Under Wine in Docker: `ready` arrives; `move` is confirmed and the pointer is there; typing in Notepad gives `typed` with a caret inside its window; Ctrl+S gives none; closing stdin ends the process.

### Task 4: The Electron app

**Files:** Create `windows/package.json`, `windows/src/{main,windows,tray}.js`, `windows/src/ui/*`.

**Interfaces — Consumes:** Tasks 1–3. **Produces:** `PIXEL_CAT_HELPER` (path to a stand-in helper) and `PIXEL_CAT_DATA` (settings folder) for tests.

- [ ] Cat, bubble and talk windows, tray and shortcut, with the colours and sizes from `stylesheet.css`.
- [ ] Run it on Linux under Xvfb with a scripted helper; check by screenshot that the cat draws, chases, talks (test mode) and asks Yes / Always / No.

### Task 5: The talking part

**Files:** Create `windows/src/{keys,agentLink}.js`, `windows/src/agent/{entry,words,env}.js`, `windows/src/ui/setup.*`; Test `tests/windows-agent.test.js`.

**Interfaces — Consumes:** `agent/{mind,brain,budget,config,permissions,persona,fakeEngine}.js`. **Produces:** `AgentLink` with the members of the Linux one (`status`, `brain`, `usage`, `ask`, `answer`, `reset`, `destroy`).

- [ ] Write failing tests: no `explain()` text shown on Windows mentions `npm`, `cd agent`, `systemctl` or `journalctl`; the persona doesn't mention a top bar; odd-case `anthropic_api_key` and `Claude_Code_Use_Bedrock` never reach the engine; keys are never written in plain text.
- [ ] Implement. The setup window covers what `npm run brain` does: api-key, claude-code (with `POLICY_NOTE`), custom, model, effort, budget, web, forget, clear keys; and it opens `mcp.json`.
- [ ] Run `npm test`, then the app in test mode under Xvfb.

### Task 6: Package and document

**Files:** Create `windows/scripts/{build.sh,package.mjs}`, `windows/{README,CHECKLIST}.md`; Modify `.gitignore`.

- [ ] Stage `windows/`, `pixel-cat@jayesh/{core,sprites}` and `agent/*.js` in their original layout; install the agent SDK for win32-x64; package without asar; zip.
- [ ] Check the zip holds `Pixel Cat.exe`, `pixel-cat-helper.exe` and the Windows engine, and no Linux binaries, keys or personal files.
- [ ] Try the packaged app under Wine; record exactly what did and didn't work.
- [ ] Write the checklist for a real PC.
