// Pure typing-anchor logic — where the cat plants itself while the user types.
// No GNOME/GJS imports allowed under core/.
//
// Blank-space heuristic: the area AHEAD of the caret is text the user has not
// written yet, so it is blank by construction. The cat sits there, on the
// same line, and stays planted until the words catch up to it.

export const AHEAD_GAP = 90;     // cat sits this far ahead of the caret
export const REANCHOR_GAP = 48;  // hop when the caret gets this close
export const HOVER = 36;         // above-line offset for the end-of-line fallback
const RIGHT_MARGIN = 40;         // min room needed ahead, else hover fallback
const HALF = 32;                 // half the on-screen cat

// caret: {x, y, height, win: {x, y, width, height}} — y is the line top,
//        win is the focused window's frame.
// prev:  the anchor returned last time, or null at the start of a session.
// workArea: {x, y, width, height} — desktop minus panels/docks.
// Returns {x, y, lineTop, hover} — the cat-center target.
export function chooseTypingAnchor(prev, caret, workArea) {
  const lineH = caret.height || 20;
  const sameLine = prev !== null && Math.abs(prev.lineTop - caret.y) < lineH / 2;
  if (prev !== null && sameLine) {
    const keep = prev.hover
      ? Math.abs(caret.x - prev.x) < REANCHOR_GAP
      : prev.x - caret.x > REANCHOR_GAP;
    if (keep)
      return prev;                 // stay planted — the whole point
  }

  let x = caret.x + AHEAD_GAP;
  let y = caret.y + lineH;         // seated on the line, over the blank remainder
  let hover = false;
  if (caret.win && x > caret.win.x + caret.win.width - RIGHT_MARGIN) {
    x = caret.x;                   // no room ahead: hover just above the line
    y = caret.y - HOVER;
    hover = true;
  }
  x = Math.min(Math.max(x, workArea.x + HALF), workArea.x + workArea.width - HALF);
  y = Math.min(Math.max(y, workArea.y + HALF), workArea.y + workArea.height - HALF);
  return {x, y, lineTop: caret.y, hover};
}
