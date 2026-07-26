// Pure typing-anchor logic — where the cat plants itself while the user types.
// No GNOME/GJS imports allowed under core/.
//
// Blank-space rule: the area ahead of the caret is only guaranteed blank when
// the caret is at the end of the text (caret.eob). Then the cat sits ON the
// line, ahead of the words. Anywhere else (mid-line edits, mid-document
// inserts) there IS text ahead and below, so the cat hovers just above the
// caret instead — above is the already-read line, the least harmful spot.

export const AHEAD_GAP = 90;     // cat sits this far ahead of the caret
export const REANCHOR_GAP = 48;  // hop when the caret gets this close
export const HOVER = 36;         // above-line offset for the hover placement
const RIGHT_MARGIN = 40;         // min room needed ahead, else hover fallback

// caret: {x, y, height, eob, win: {x, y, width, height}} — y is the line top,
//        eob true when the caret is at the end of the widget's text (blank
//        ahead by construction), win the focused window's frame.
// prev:  the anchor returned last time, or null at the start of a session.
// workArea: {x, y, width, height} — desktop minus panels/docks.
// half: half the rendered cat size (defaults to the classic 64px cat).
// Returns {x, y, lineTop, hover} — the cat-center target.
export function chooseTypingAnchor(prev, caret, workArea, half = 32) {
  const lineH = caret.height || 20;
  const sameLine = prev !== null && Math.abs(prev.lineTop - caret.y) < lineH / 2;
  if (prev !== null && sameLine) {
    const keep = prev.hover
      ? Math.abs(caret.x - prev.x) < REANCHOR_GAP
      : prev.x - caret.x > REANCHOR_GAP;
    if (keep)
      return prev;                 // stay planted — the whole point
  }

  const blankAhead = caret.eob !== false;   // unknown counts as blank
  let x, y, hover;
  if (blankAhead) {
    x = caret.x + AHEAD_GAP;
    y = caret.y + half;            // top edge level with the line top: the
    hover = false;                 // written line above stays fully visible
    if (caret.win && x > caret.win.x + caret.win.width - RIGHT_MARGIN) {
      x = caret.x;                 // no room ahead: hover just above the line
      y = caret.y - HOVER;
      hover = true;
    }
  } else {
    x = caret.x;                   // text ahead — hover above the caret
    y = caret.y - HOVER;
    hover = true;
  }
  x = Math.min(Math.max(x, workArea.x + half), workArea.x + workArea.width - half);
  y = Math.min(Math.max(y, workArea.y + half), workArea.y + workArea.height - half);
  return {x, y, lineTop: caret.y, hover};
}

// Per-tick session glue (pure, so adapters stay one-liners and it is
// testable): recompute the anchor on keystroke ticks, keep it while the
// typing session is alive, drop it when the session ends.
export function nextAnchor(prev, typing, caret, sessionAlive, workArea, half = 32) {
  if (typing && caret)
    return chooseTypingAnchor(prev, caret, workArea, half);
  return sessionAlive ? prev : null;
}
