# Next Steps: Try v4.1 (the cat talks, and asks before it acts)

**Already done:** the agent (the cat's thinking part) is installed as a background
service and running the new version. All automated tests pass, and a headless
GNOME Shell run covered the talk box, the bubble, the Yes / No buttons, Super+K
and teardown.

**Your steps:**

1. **Choose its brain** (once):

   ```bash
   cd ~/project/pixel-cat/agent
   npm run brain -- api-key        # an Anthropic API key (asks for it): the clearly allowed choice
   # or
   npm run brain -- claude-code    # your Claude Code login: read the note it prints first
   ```

   It found your Claude Max login, and one accidental test message through it
   worked ("Mrrp, I'm right here, curled up by your cursor!"). Anthropic's
   docs, though, point apps built on their SDK to API keys; the README explains.
2. **Turn the cat back on** if you switched it off: click its top-bar button,
   then **Cat enabled**.
3. **Log out and log back in.** Wayland can't reload extension code. (The agent
   doesn't need this; only the cat's on-screen part does.)

Logs if anything misbehaves: `journalctl --user -u pixel-cat-agent -f` (the agent)
and `journalctl -f /usr/bin/gnome-shell | grep pixel-cat` (the cat).

## Test checklist

- [ ] **1. The shortcut** — press **Super+K**. The cat's menu opens with the
  cursor already in the "Talk to the cat…" box, and a "Brain: …" line shows
  what you chose.
- [ ] **2. Talking** — type `hi!` and press Enter. The menu closes, the cat taps
  its paws with `···` above it, then answers in a speech bubble.
- [ ] **3. Asking first** — ask "what's the weather in Pune right now?". It
  searches the web without asking (that's allowed), then answers. Then ask it to
  read a page, e.g. "what's on example.com?": the cat walks over to your pointer
  and asks "Open https://example.com…?" with **Yes / Always / No**. Try **No**
  once (it must accept that), then ask again and say **Yes**.
- [ ] **4. From the keyboard** — when it asks, press Super+K: the question is at
  the top of the menu, with "Yes, do it / Always allow this / No".
- [ ] **5. Honest** — ask "send a message to my mom". With no messaging app
  connected, it must say it can't, never that it did.
- [ ] **6. An app** — add one, for example a notes or calendar MCP server:
  `cd ~/project/pixel-cat/agent && npm run mcp -- add NAME COMMAND...`, then ask
  the cat to use it. It must ask before each action.
- [ ] **7. Memory within a chat** — "what did I just ask you?" works; after
  **Start a new chat** it doesn't.
- [ ] **8. Out of your way** — while a bubble shows, type in an editor: it hides,
  and comes back when you stop.
- [ ] **9. The off switch** — with a question open, turn *Cat enabled* off: the
  question goes away (answered "no"), and the talk box says "Turn the cat on to
  talk".
- [ ] **10. v3 still works** — chase, shy mode, typing paws, cursor play after
  idling, and the other menu items behave as before.

`npm run brain` shows what it uses now and how to change it (including a custom
endpoint: `npm run brain -- custom URL MODEL`).

If anything misbehaves, note what you did and what the cat did instead.
