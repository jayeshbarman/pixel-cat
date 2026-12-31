# Pixel Cat for Windows

The same cat as the GNOME extension, for Windows 10 (1809 or later) and 11, 64-bit.
It shares the cat's behaviour (`../pixel-cat@jayesh/core/`) and its mind
(`../agent/`) with the Linux version; only what touches Windows lives here.

## Run it

1. Unzip `Pixel-Cat-4.1.0-windows-x64.zip` anywhere, for example into Documents.
2. Open the folder and start **Pixel Cat.exe**.
3. The app isn't signed, so Windows may say it "protected your PC". Choose
   **More info**, then **Run anyway**.

The cat's icon appears by the clock (perhaps behind the **^**).

- **Click** the icon, or press **Ctrl+Alt+K**, to talk to the cat.
- **Right-click** it for the menu: on/off, behaviour, play, keep-awake, speed,
  size, come here, nap, new chat, the cat's brain, quit.

To have the cat there every time you sign in: press **Win+R**, type
`shell:startup`, press Enter, and put a shortcut to `Pixel Cat.exe` in that folder.

To remove it: quit from the menu, delete the folder, and delete `%APPDATA%\Pixel Cat`.

## Its brain

The cat runs, plays and naps without one. To talk, choose what it thinks with:
right-click the icon, **The cat's brain…**. The choices are the same as
`npm run brain` on Linux; read the notes about each in the main README. API keys
are encrypted for your Windows account and never shown again.

Apps (MCP servers) go into `mcp.json`, which **Edit mcp.json** opens. It has the
format of Claude Code's `.mcp.json`. Programs started with `npx` need `cmd` in front:

```json
{"mcpServers": {"notes": {"command": "cmd", "args": ["/c", "npx", "-y", "@acme/notes-mcp"]}}}
```

## What differs from Linux

| Linux | Windows |
|---|---|
| Super+K | Ctrl+Alt+K (Win+K is Windows' own). Change `talk-shortcut` in `settings.json`. |
| Talk box in the menu | Its own small box by the clock |
| `npm run brain`, `npm run mcp` | The setup window |
| GNOME keyring | Encrypted by Windows |
| `ANTHROPIC_API_KEY` in `agent.env` | Not used: the key from the setup window counts, whatever other programs have set |
| Playing keeps the PC awake by itself | Only **Keep screen awake** does |

## Privacy

`pixel-cat-helper.exe` notices *that* you typed and where the text cursor is, so
the cat can sit beside it. Which key it was is dropped at once: it is never
stored, sent, or even passed on to the rest of the app (`helper/src/keys.rs`).
To sit beside your words and not on them, it also looks whether the next few
characters after the text cursor are blank. Only that yes or no leaves it.

## When something is wrong

Everything is in `%APPDATA%\Pixel Cat`: `settings.json`, `agent.json`,
`mcp.json`, `agent.log` (what the thinking part did) and `cat.log` (problems of
everything else). Both logs start afresh each time the cat starts.

- **The cat ignores your typing in one app:** that app doesn't tell Windows where
  its text cursor is. Programs run as administrator are out of reach too.
- **The cat never plays with the pointer:** a window that can't be inspected
  counts as text from edge to edge. Turn off **Avoid text areas**, or leave some
  desktop visible.
- **Typing, play and text avoidance all stopped:** antivirus may have blocked
  `resources\app\windows\bin\pixel-cat-helper.exe`.

## Build it

From Linux (or Windows with Git Bash), with Node 22+ and Rust:

```bash
cd windows
npm install --omit=optional         # skips the Linux engine; packaging fetches the Windows one
rustup target add x86_64-pc-windows-gnu
sudo apt install gcc-mingw-w64-x86-64-win32
npm run helper                      # windows/bin/pixel-cat-helper.exe
npm run package                     # windows/dist/*.zip
```

`npm test` in the repo root covers both versions; `cargo test` in `helper/`
covers the key rules and the protocol. `npm start` runs the app on Linux too:
the cat chases and naps, but typing and play need the helper. With
`PIXEL_CAT_FAKE_MIND=1` it talks without any model.

How the parts fit together:
[`docs/superpowers/specs/2026-12-26-pixel-cat-windows-design.md`](../docs/superpowers/specs/2026-12-26-pixel-cat-windows-design.md).
