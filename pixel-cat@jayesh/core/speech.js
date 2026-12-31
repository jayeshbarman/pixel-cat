// What the cat is saying, for how long, and where its speech bubble goes.
// Pure logic. RULE: nothing under core/ may import GNOME/GJS modules.

export const MIN_SHOW_MS = 4000;     // even a one-word answer stays up long enough to notice
export const MAX_SHOW_MS = 20000;
export const MS_PER_CHAR = 60;       // a relaxed reading pace
export const DOTS = ['·', '··', '···'];
export const DOT_TICKS = 4;          // ticks per frame of the "thinking" dots
export const GAP = 6;                // px between the cat and its bubble

export function createSpeech() {
  return {
    text: null,
    kind: null,         // 'reply' | 'problem' while something is being said
    ticksLeft: 0,       // how much longer the current line stays up
    waitTicks: 0,       // asked, no answer yet: show the dots for up to this long
    thinkingTicks: 0,   // drives the dots animation
    questions: [],      // [{id, text}]: the cat needs a yes or no (oldest first)
  };
}

export function showTicks(text, tickMs) {
  const ms = Math.min(MAX_SHOW_MS, MIN_SHOW_MS + text.length * MS_PER_CHAR);
  return Math.ceil(ms / tickMs);
}

// A new line replaces whatever was showing.
export function say(speech, text, kind, tickMs) {
  speech.text = text;
  speech.kind = kind;
  speech.ticksLeft = showTicks(text, tickMs);
  speech.waitTicks = 0;
}

// The human just asked something: show the dots straight away, before the
// agent has even reported that it is thinking (it may still be starting up).
export function awaitReply(speech, ticks) {
  speech.waitTicks = ticks;
}

export function waiting(speech) {
  return speech.waitTicks > 0;
}

// The agent wants to use a tool and needs the human's yes or no. Questions
// wait in line and are shown one at a time, ahead of anything else.
export function addQuestion(speech, id, text) {
  if (!speech.questions.some(q => q.id === id))
    speech.questions.push({id, text});
}

export function settleQuestion(speech, id) {
  speech.questions = speech.questions.filter(q => q.id !== id);
}

export function openQuestion(speech) {
  return speech.questions[0] ?? null;
}

// One tick of the bubble. Returns {text, kind} to draw (plus `id` for a
// question, kind 'confirm'), or null for none.
//   thinking: the agent is working on an answer.
//   paused:   show nothing for now (the human is typing and the bubble would
//             sit on their text); a line keeps its remaining time for later.
export function stepSpeech(speech, {thinking = false, paused = false} = {}) {
  const expecting = speech.waitTicks > 0;
  if (expecting)
    speech.waitTicks--;
  if (paused)
    return null;
  const question = speech.questions[0];
  if (question)
    return {text: question.text, kind: 'confirm', id: question.id};
  if (speech.ticksLeft > 0) {
    speech.ticksLeft--;
    return {text: speech.text, kind: speech.kind};
  }
  speech.text = null;
  speech.kind = null;
  if (thinking || expecting) {
    const frame = Math.floor(speech.thinkingTicks / DOT_TICKS) % DOTS.length;
    speech.thinkingTicks++;
    return {text: DOTS[frame], kind: 'thinking'};
  }
  speech.thinkingTicks = 0;
  return null;
}

// Top-left corner for a bubble of `size` ({width, height}): centred above the
// cat, or below it when there's no room above, always inside the work area.
export function placeBubble(cat, size, workArea) {
  const wa = workArea;
  const w = size.width;
  const h = size.height;
  let x = cat.x - w / 2;
  x = w >= wa.width ? wa.x : Math.min(Math.max(x, wa.x), wa.x + wa.width - w);

  let y = cat.y - cat.half - GAP - h;
  let below = false;
  if (y < wa.y) {
    y = cat.y + cat.half + GAP;
    below = true;
    if (y + h > wa.y + wa.height)              // fits neither way: stay on screen
      y = Math.max(wa.y, wa.y + wa.height - h);
  }
  return {x: Math.round(x), y: Math.round(y), below};
}
