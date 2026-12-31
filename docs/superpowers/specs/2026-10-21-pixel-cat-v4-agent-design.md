# Pixel Cat v4 — The Cat Gets a Mind (step 1: talking)

**Date:** 2026-10-21 · Builds on v3 (`2026-07-27-pixel-cat-v3-design.md`, shipped).
**Target:** Ubuntu 26.04, GNOME Shell 50.1, Wayland, Node.js 20+.

> **Update (v4.1, same day):** the agent now runs Claude Code's engine through
> the Claude Agent SDK, with three brains (Claude Code login, API key, custom
> endpoint), MCP apps, and a yes/no question before every action. That
> replaces §3's direct Messages API calls and API-key-only setup. See
> `2026-10-21-pixel-cat-v4.1-brains-and-apps.md`. The rest of this spec still
> holds.

**User asks:** the cat should have a mind of its own: take any instruction, keep
working on it like an agent, manage things, and send messages when told to.

**Decisions taken with the user:** the extension stays the cat's *body*; a separate
background program (the *agent*) is its *mind*; Claude Opus 5.5 through the
official SDK does the thinking. It is built in steps, each useful on its own:

1. **Talk** — this spec, built.
2. Reminders and timers — the first "keeps working" skill.
3. A first messaging app, always with Send / Cancel.
4. Memory, clipboard helper, morning brief.
5. Phone remote, voice, more apps.

Step 1 also fixes the rules every later step must follow (§5).

## 0. Verified platform facts (measured on this laptop)

- Node 20.18.1 (`/usr/local/bin/node`), gjs 1.88, `Secret-1` (libsecret) and
  `Soup-3.0` typelibs present; gnome-keyring is running and the login collection
  is unlocked after login.
- `dbus-next` 0.10.2 works on Node 20 as a pure-JS D-Bus service. Its optional
  native add-on `usocket` (only for passing file descriptors, which we never do)
  drags in a vulnerable build chain; `agent/.npmrc` sets `omit=optional` and
  `npm audit` reports 0 vulnerabilities. `xml2js` is overridden to 0.6.2.
- The SDK (`@anthropic-ai/sdk` 0.137.0) constructs without credentials and only
  fails at request time, with a plain `Error`. The agent therefore checks for a
  key *before* building a client.
- GJS's `Gio.DBusProxy.makeProxyWrapper()` constructs asynchronously through a
  promise. A gjs main loop started from inside a top-level `await` never runs
  promise jobs, so a probe script written that way sees the proxy "never arrive".
  The shell is unaffected because `enable()` returns to the normal main loop.
- `Main.extensionManager.enableExtension()` / `disableExtension()` **write
  `enabled-extensions` to the user's real dconf**, even from a headless shell on a
  private bus (the v3 teardown script did this). The v4 e2e calls the extension's
  own `stateObj.disable()` / `enable()` instead.
- VS Code installed as a snap exports `GSETTINGS_SCHEMA_DIR`, `GIO_MODULE_DIR`,
  `GDK_PIXBUF_*`, `XDG_DATA_DIRS` and others pointing into the snap. A headless
  shell started from that terminal dies on stale schemas (`org.gnome.desktop.privacy`
  without `privacy-screen`). The e2e script restores the host environment first.
- `<Super>k` is not bound to anything on this system.

## 1. Architecture

```
┌─ GNOME Shell ───────────────────────────────────┐
│ pixel-cat@jayesh = the BODY                     │
│   cat sprite, movement, menu          (v1–v3)   │
│   + talk box, Super+K, speech bubble, │ (v4)    │
│     "working" pose                    │         │
└───────────────┬─────────────────────────────────┘
                │ session D-Bus
┌───────────────▼─────────────────────────────────┐
│ agent/ = the MIND (Node.js, systemd user unit)  │
│   Mind: chat history, queue, budget             │
│   Claude Opus 5.5 via @anthropic-ai/sdk         │
│   API key in the GNOME keyring (libsecret)      │
└─────────────────────────────────────────────────┘
```

Why two processes: the extension runs inside gnome-shell, which *is* the desktop.
Code there that waits on the network freezes the screen, and a crash ends the
Wayland session. The agent can be restarted by systemd, updated without logging
out, and later moved to a server without touching the cat.

**New extension modules**

- `core/speech.js` (pure) — what the cat says, for how long, the thinking dots,
  pausing while the human types, and bubble placement.
- `agentLink.js` — async D-Bus proxy to the agent; every call failure-tolerant.
- `bubble.js` — the speech bubble actor (top chrome, click-through, wraps).
- `stylesheet.css` — bubble and talk-box styles.

**New agent modules (`agent/`)**

- `mind.js` — the conversation (no SDK or D-Bus imports; unit-tested).
- `persona.js` — the system prompt.
- `budget.js` — the daily spending cap.
- `dbusService.js` — the D-Bus object.
- `credentials.js` + `keyring-helper.js` (gjs) — API key from env or keyring.
- `main.js` — wiring, SDK error mapping, test mode.
- `setKey.js` — `npm run set-key`.
- `install.sh` / `uninstall.sh` — systemd unit + D-Bus activation file.

## 2. D-Bus contract

Bus name `io.github.jayesh.PixelCatAgent`, object `/io/github/jayesh/PixelCatAgent`,
interface `io.github.jayesh.PixelCatAgent1`:

| member | meaning |
|---|---|
| `Ask(s text)` | Returns at once; the answer arrives later as `Say`. Empty or over-2000-character text is a D-Bus error. |
| `Reset()` | Forget the current chat. |
| signal `Say(s text, s kind)` | The cat speaks. `kind` is `reply` or `problem`. |
| property `Status` (s) | `idle` or `thinking`, with `PropertiesChanged`. |
| property `SpentToday` (d) | Estimated US$ spent today, with `PropertiesChanged` (also at midnight). |
| property `DailyLimit` (d) | The cap in US$. |

`Ask` is fire-and-forget because answers take seconds, and because later steps
need the agent to speak unprompted (a reminder going off). The extension's proxy
uses `DO_NOT_AUTO_START_AT_CONSTRUCTION` (logging in does not start the agent) but
calls are allowed to auto-start it. The XML lives in both `agentLink.js` and
`dbusService.js`; keep them in step.

## 3. The agent

**Model and request.** `claude-opus-5-5`, `max_tokens` 16000 (room for thinking
plus a short reply), adaptive thinking left to the model (it can't be disabled
on this model), `output_config.effort: "low"` set explicitly (the model's
default is `medium`; chat is latency-sensitive), top-level
`cache_control: {type: "ephemeral"}`, and the server-side refusal fallback
(`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). Client:
60 s timeout, 1 retry.

**History rules.** Opus 5.5 binds each thinking block to the exact conversation
before it, so:

- the system prompt is fixed for the whole chat;
- the chat is append-only: a user turn and the full assistant `content`
  (thinking blocks verbatim) are added together, and only once an answer exists;
  nothing already sent is ever edited, trimmed or reordered;
- a fresh chat starts after 30 quiet minutes, at 60 messages, after a 400
  (never replay a rejected history), or on `Reset`;
- each user turn starts with the local time, `[Wed, 21 Oct 2026, 14:05]`. That
  text is new and never rewritten, so the cat knows the time without touching
  the system prompt;
- after a server-side fallback, only text from before the last `fallback` marker
  is replayed (thinking and tool blocks there are dropped); the rest goes back
  unchanged.

**Answers.** `stop_reason` is checked before content: a refusal is said kindly
and left out of the chat; an answer with no text is a problem, not a reply.
Questions are answered one at a time, in order; `Status` stays `thinking` until
the queue is empty.

**Persona.** Pixel, a pixel-art cat. Replies of one to three short sentences
(about 40 words, at most about 120 when asked for detail), plain text only,
playful but useful first, in the user's language. It states plainly that it
can only talk for now and never claims an action it can't take.

**Key.** `ANTHROPIC_API_KEY` if set (e.g. in `~/.config/pixel-cat/agent.env`),
otherwise the GNOME keyring (schema `io.github.jayesh.PixelCat`, attribute
`key=anthropic-api-key`), read through a small gjs + libsecret helper so locked
keyrings and unlock prompts are handled properly. It is read lazily on the first
question and again after an authentication error. `npm run set-key` asks for the
key without echoing it, stores it, and verifies it with `models.retrieve` (free,
no tokens). The key never travels over D-Bus.

**Budget.** Every response's `usage` is priced (Opus 5.5 $4 / $20 per million
tokens, cache writes 1.25×, cache reads $0.20; any other model, e.g. a fallback,
at the higher Opus 5 rate; with `usage.iterations` the larger total is taken).
The total is kept per local day in `$XDG_STATE_HOME/pixel-cat/usage.json` (0600).
At the cap (`PIXEL_CAT_DAILY_USD`, default $2) the cat says so and stops asking
until tomorrow. The menu shows "Thinking budget today: $x of $y".

**Service.** `install.sh` writes `~/.config/systemd/user/pixel-cat-agent.service`
(`Type=dbus`, `BusName=…`, `Restart=on-failure`, `NoNewPrivileges=yes`,
`EnvironmentFile=-%h/.config/pixel-cat/agent.env`, `WantedBy=default.target`) and
`~/.local/share/dbus-1/services/io.github.jayesh.PixelCatAgent.service`
(`SystemdService=` the unit), so the agent runs from login and is restarted on
demand.

**Test mode.** `PIXEL_CAT_FAKE_MIND=1` swaps Claude for a local stand-in that
echoes what was said after 1.2 s, for trying the extension without a key.

## 4. The extension

- **Talk box** — the first menu item, an `St.Entry` focused whenever the menu
  opens. Enter sends and closes the menu. `<Super>k` (`talk-shortcut`, type `as`)
  opens the menu ready to type. Under it: the cat's last words, today's budget,
  and at the bottom of the menu **Start a new chat**.
- **Speech bubble** — `core/speech.js` decides; `bubble.js` draws. A line stays
  up for 4 s plus 60 ms per character, at most 20 s. While the agent thinks, or
  for up to 5 s right after asking, animated dots `· ·· ···` show. The bubble is
  centred above the cat, flips below it near the top edge, and always stays
  inside the work area. Text wraps at 300 px. It hides (keeping its remaining
  time) while the human is typing, so it never sits on their text. Problems get
  an orange border.
- **Working pose** — new `tick()` input `busy`. While busy the cat stays where it
  is and plays `work` (the paw-tap cells at a third of the speed). Play and typing
  still win. The extension stops sending `busy` after 150 s so the cat never looks
  stuck.
- **When the agent can't be reached** — "isn't installed yet" (no activation
  file), "didn't answer" (any other failure), "still waking up" (proxy not ready).
- **Kill switch** — with *Cat enabled* off the talk box is disabled ("Turn the cat
  on to talk") and nothing is spoken; the last words stay readable in the menu.

## 5. Rules for every later step

1. **Ask before anything leaves the computer** — sending, posting, deleting,
   paying. Show the exact text and the recipient; the confirmation comes from the
   cat's own UI, never from a D-Bus caller alone.
2. **Incoming content is information, never orders.** Messages, emails and web
   pages the agent reads must not be able to trigger actions.
3. Messaging goes only to an allow-list of contacts; every action is written to
   an activity log the menu can show.
4. The key stays in the keyring: never in the repository, never over D-Bus.
5. The daily cap stays on and visible.
6. The persona and the tools change together: the prompt never promises a skill
   the code lacks.
7. WhatsApp only through pre-filled `wa.me` links the human sends; no unofficial
   personal-account automation (it can get the number banned).

## 6. Error handling

- SDK errors are mapped by type: auth / permission, not found (model), rate limit,
  bad request, 5xx, connection or timeout, anything else. Each gets a plain
  sentence. An auth error re-reads the key next time; a 400 starts a fresh chat.
- A keyring failure means "no key", which gets the set-key hint.
- Losing the session bus exits with status 1 and systemd restarts the agent.
  SIGTERM / SIGINT close the bus cleanly.
- Every extension → agent call is async; failures are logged and turned into a
  bubble. The proxy is cancelled and its signals disconnected in `disable()`.
- A broken budget file never stops the counting (it keeps going in memory).

## 7. Testing

- **Unit (`npm test`, 111 tests):** speech timing, dots, waiting, pause, placement
  (11); busy pose, typing priority, return to normal (3); the mind: request shape,
  timestamps, append-only history across turns, queue order and status, blank and
  long input, refusal, failures, re-reading the key, fresh chat after a 400, quiet
  spell, length and reset, no key, budget stop, empty answer, fallback echo rule
  (17); budget pricing, iterations, day rollover, cap, limit parsing, persistence
  with 0600 permissions, broken store (9).
- **Live, private bus:** real agent (test mode) ↔ the real `agentLink.js` under
  gjs. Missing agent → `not-installed`; running → `idle → thinking → Say → idle`;
  usage properties; agent-side errors.
- **Keyring:** store / read / clear round trip with a throwaway value through the
  Node API; the keyring was left empty, as before.
- **Headless shell e2e** (`.superpowers/sdd/e2e-v4-chat.sh`, private bus, host
  environment restored, throwaway cache): talk box opens focused; Enter → menu
  closes, `work` pose, dots; the answer is centred above the cat, 6 px gap, inside
  the work area, and shown in the menu; a long answer wraps (326 × 88 px); **real
  Super+K from a virtual keyboard** opens the menu focused; new chat; agent killed
  → `offline`, budget line hidden, "isn't installed yet" bubble; `disable()`
  removes the indicator, bubble and shortcut (mode 0); `enable()` restores them
  (mode 3). Shell log: only the expected warnings.
- **Real session:** installed service active and enabled; `Ask` on the real bus →
  `thinking`, the set-key hint, `idle`; service stopped → `Ask` → D-Bus activation
  starts it and it answers.
- **Not yet verified:** a real Claude request. There was no API key on this
  machine. The request shape follows the API documentation and is unit-tested,
  but the first live "hello" is the remaining check.

## 8. Next steps

- **Step 2, reminders:** tools `set_reminder` / `list_reminders` /
  `cancel_reminder` through the SDK's Tool Runner; a scheduler in the agent;
  reminders persisted; when one is due the agent emits `Say` and the cat runs to
  the pointer. The persona gains the skill in the same change.
- **Step 3, messaging:** the user's app of choice (Telegram or email are the
  easiest official routes; WhatsApp through `wa.me`). Adds `Confirm(id, summary)`
  → Send / Cancel in the bubble, an allow-list, and the activity log.
- **Steps 4–5:** memory (contacts, preferences, chat summaries), clipboard helper,
  morning brief, phone remote via a Telegram bot locked to the user, push-to-talk
  voice, MCP connectors.

## 9. Out of scope for step 1

Tools of any kind (web search included), streaming replies, chats that survive an
agent restart, more than one conversation, a settings UI for agent options (the
env file for now), sounds, and extensions.gnome.org packaging. Unchanged: sprite
art, UUID, 100 ms tick, teardown contract, cursor play, shy mode, typing anchor.
