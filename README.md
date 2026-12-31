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

The cat can also talk and act. Press **Super+K** (or click its top-bar
button), type, and press Enter: it sits and taps its paws while it thinks, then
answers in a speech bubble. It thinks with Claude (through an Anthropic API
key, your Claude Code login, or an Anthropic-compatible endpoint), can search
the web, and can use apps you connect over MCP, always asking you first before
it acts. See
`docs/superpowers/specs/2026-10-21-pixel-cat-v4.1-brains-and-apps.md`.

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

## Talking to the cat

The cat's thinking part is a background program in `agent/` (Node.js 20+). It
runs Claude Code's own engine (the Claude Agent SDK) as a systemd user service
and talks to the extension over D-Bus.

```bash
./agent/install.sh   # once: installs and starts the agent service
```

Then choose what it thinks with (once), press Super+K and say hello. (After
first installing v4, log out and back in so the shell loads the new extension
code.)

### Its brain

```bash
cd agent
npm run brain                         # what it thinks with right now
npm run brain -- api-key              # an Anthropic API key: paid per use, $2/day cap
npm run brain -- claude-code          # your Claude Code login (read the note below)
npm run brain -- custom URL MODEL     # any Anthropic-compatible endpoint + its key
npm run brain -- model NAME|default   # e.g. opus, sonnet, claude-opus-5-5
npm run brain -- effort low|medium|high|xhigh|max
npm run brain -- budget 5             # the API-key brain's daily cap, in US$
```

Keys go into your GNOME keyring, never into a file.

**About the Claude Code login:** it works, but Anthropic's docs say apps built
with the Claude Agent SDK should use an API key, and that subscription logins are
meant for ordinary use of Claude Code and Anthropic's own apps. Whether your own
personal tool may use your own login isn't clearly addressed; the docs suggest
asking Anthropic. An API key is the clearly allowed choice. See
<https://code.claude.com/docs/en/legal-and-compliance> and
<https://code.claude.com/docs/en/agent-sdk/overview>.

**About custom endpoints:** the endpoint must speak Anthropic's Messages API
(`/v1/messages`, streamed and unbuffered). Gateways such as LiteLLM can provide
that for other providers. Add `--x-api-key` if it wants that header instead of
`Authorization: Bearer`. Anthropic doesn't support pointing Claude Code at
non-Claude models through a gateway, so treat those as best effort.

### Apps (MCP servers)

```bash
npm run mcp                                            # list them
npm run mcp -- add notes npx -y @acme/notes-mcp        # a local server
npm run mcp -- add --env TOKEN=abc todo todo-mcp       # ...with environment variables
npm run mcp -- add --header "Authorization: Bearer TOKEN" github https://api.example.com/mcp
npm run mcp -- add-json NAME '{"type":"http","url":"https://..."}'   # Claude Code's .mcp.json format
npm run mcp -- remove NAME
```

They are kept in `~/.config/pixel-cat/mcp.json` (private to you), separate from
Claude Code's own MCP servers.

### It asks before it acts

Before the cat uses an app's tool or opens a web page, it walks over to your
pointer and asks, with **Yes**, **Always** and **No** buttons. The same question
appears at the top of its menu, so the keyboard works too (Super+K, then the
arrow keys). No answer within 3 minutes counts as no, and so does turning the cat
off. Searching the web is the only action allowed without asking. **Always**
remembers a tool; `npm run brain -- forget TOOL` takes that back.

- **Its own sandbox:** no shell and no file access, and none of your Claude Code
  settings, CLAUDE.md files or plugins. It has only web search, web pages and the
  apps you add. It works in `~/.local/share/pixel-cat/workspace`.
- **Privacy:** what you type, and whatever its tools return, goes to the brain
  you chose. The API-key and custom brains run with a separate engine config, so
  they can never see (or send) your Claude login.
- **Shortcut:** change it with
  `gsettings --schemadir pixel-cat@jayesh/schemas set org.gnome.shell.extensions.pixel-cat talk-shortcut "['<Super>j']"`.
- **Forgetting:** **Start a new chat** in the menu, or 30 quiet minutes.
- **Remove:** `./agent/uninstall.sh`; `cd agent && npm run brain -- clear-keys`
  deletes its keys.

## Development

- `npm test` — unit tests for the behavior core (plain Node, no GNOME needed).
- `dbus-run-session -- gnome-shell --nested --wayland` — try the cat in a
  nested shell without risking your session.
- Debug logs: `journalctl -f /usr/bin/gnome-shell`; the agent's:
  `journalctl --user -u pixel-cat-agent -f`.
- Agent without any model (no login, no cost): stop the service, then
  `PIXEL_CAT_FAKE_MIND=1 node agent/main.js`. The cat echoes you, and "use a
  tool" makes it ask permission for a pretend notes app.
- Headless end-to-end test: `sh .superpowers/sdd/e2e-v4-chat.sh` (its own bus,
  its own in-memory settings).
- After editing `agent/`: `systemctl --user restart pixel-cat-agent`. No logout
  needed; only extension code needs one.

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
coordinates plus the focused window frame). Pass `busy: true` while the agent is
thinking and `asking: true` while it waits for a yes or no, and drive the
speech bubble with `core/speech.js` (what to show, for how long, where, and
which question is open). The agent in `agent/` is plain Node; only its D-Bus link
and the keyring helper are Linux-specific. Never add a `gi://` import under
`core/`.

## Credits

Sprite art: the classic Neko cat (Naoshi Watanabe / Kenji Gotoh, 1980s),
as distributed by [oneko.js](https://github.com/adryd325/oneko.js).
