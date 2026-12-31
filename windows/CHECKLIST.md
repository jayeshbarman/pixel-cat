# Try it on a real Windows PC

The app was built and tested on Linux. The items marked **new** could not be
tested there at all, so they are the likeliest to need fixing. If something
misbehaves, note the item number, what you did, and what the cat did instead, and
keep `cat.log` and `agent.log` from `%APPDATA%\Pixel Cat`.

**The cat**

- [ ] **1. Start** — start `Pixel Cat.exe`. The cat appears, with no black or
  white box around it (**new**), and its icon shows by the clock.
- [ ] **2. Chase** — move the mouse, without clicking. The cat runs after it and
  sits down beside it. It never walks onto the taskbar.
- [ ] **3. Click through it** (**new**) — click something right under the cat.
  The click lands there, and the window you were typing in keeps the focus.
- [ ] **4. Typing** (**new**) — type at the end of the text in each of these. The
  cat sits just ahead of your words and taps along:
  - [ ] Notepad
  - [ ] Chrome or Edge (a text box on a page)
  - [ ] Word
  - [ ] VS Code
  - [ ] Windows Terminal
- [ ] **5. Mid-text** (**new**) — click into the middle of a paragraph and type.
  The cat sits just above the line instead of on your words.
- [ ] **6. Not typing** (**new**) — press Ctrl+C, the arrow keys, or keys in a game. The
  cat doesn't care. Then type in the browser's address bar, open a video, click it and
  press Space: the cat doesn't run back to the address bar.
- [ ] **7. Play** — leave the PC alone for 2 minutes with some desktop visible. The
  cat grabs the pointer and carries it around, and never lets go by itself
  (**new**). Touch the mouse or any key: it lets go at once. Try it again with a
  browser window filling the screen: it plays in the empty parts of the page.
- [ ] **8. Fullscreen** (**new**) — play a fullscreen video and leave it for 2
  minutes. The cat leaves the pointer alone.
- [ ] **9. Scaling** (**new**) — repeat 2 and 7 with the display at 125% or 150%.
  The cat keeps its size and place. With two displays, it follows you across.
- [ ] **10. Menu** — right-click the icon. Try each entry; the settings are still
  there after quitting and starting again.
- [ ] **11. Lock** (**new**) — press Win+L, then sign in again. The cat carries on.
- [ ] **12. No drag** (**new**) — typing feels as quick as without the cat, in the browser,
  Word and a game. VS Code may ask whether you use a screen reader: answer No.

**Talking**

- [ ] **13. Shortcut** — press Ctrl+Alt+K. The talk box opens by the clock (**new**),
  ready to type.
- [ ] **14. No brain yet** — say hi. The cat tells you to choose its brain.
- [ ] **15. Brain** (**new**) — right-click the icon, **The cat's brain…**, choose one
  and save. A wrong API key is refused with the reason.
- [ ] **16. Chat** (**new**) — say hi again. Dots, then an answer in the bubble, with a soft
  shadow around it and no black ring.
- [ ] **17. Asking** (**new**) — ask "what's on example.com?", leaving the pointer by the
  clock. The cat comes as close as it can and asks. **No** is respected; then try **Yes**.
- [ ] **18. Off** — with a question open, untick **Cat enabled**. The cat and the
  question go away.
- [ ] **19. Quit** — choose Quit. In Task Manager, no `Pixel Cat`,
  `pixel-cat-helper` or `claude` started by the cat is left (**new**). If you added apps
  (MCP servers), look for a leftover `node` or `cmd` too.
