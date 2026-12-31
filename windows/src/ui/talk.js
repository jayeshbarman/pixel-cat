// The talk box: what the top of the GNOME menu shows (indicator.js), with the
// same words. Enter sends, Escape closes. Plain text only, never markup.
const $ = id => document.getElementById(id);
const entry = $('entry');
let questionId = null;

function line(id, text) {
  $(id).hidden = !text;
  $(id).textContent = text ?? '';
}

app.on('talk:state', ({enabled, question, reply, brain, usage}) => {
  entry.disabled = !enabled;
  entry.placeholder = enabled ? 'Talk to the cat\u2026' : 'Turn the cat on to talk';
  questionId = question?.id ?? null;
  line('question', question && `Pixel asks: ${question.text}`);
  $('choices').hidden = !question;
  line('reply', reply && (reply.kind === 'problem' ? `\u26a0 ${reply.text}` : `Pixel: ${reply.text}`));
  line('brain', brain && `Brain: ${brain}`);
  line('usage', usage?.limit
    ? `Thinking budget today: $${usage.spent.toFixed(2)} of $${usage.limit.toFixed(2)}` : null);
});

app.on('talk:focus', () => entry.focus());

new ResizeObserver(() => {
  app.send('talk:height', Math.ceil($('talk').getBoundingClientRect().height));
}).observe($('talk'));

entry.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing)   // Enter also ends Hindi, Chinese... input
    return;
  const text = entry.value.trim();
  if (!text)
    return;
  entry.value = '';
  app.send('talk:say', text);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape')
    app.send('talk:close');
});

for (const button of $('choices').children) {
  button.addEventListener('click', () => {
    if (questionId)
      app.send('talk:choice', {id: questionId, choice: button.dataset.choice});
  });
}
