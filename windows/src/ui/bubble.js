// Draws what the cat says and reports how big that turned out, so the app can
// fit the window around it. Everything shown is plain text, never markup.
const bubble = document.getElementById('bubble');
const text = document.getElementById('text');
const buttons = document.getElementById('buttons');
let question = null;

app.on('bubble:show', ({text: words, kind, id, ready}) => {
  const asking = kind === 'confirm' && ready;
  question = asking ? id : null;
  text.textContent = words;
  bubble.className = kind;
  buttons.hidden = !asking;
  const {width, height} = bubble.getBoundingClientRect();
  app.send('bubble:size', {width: Math.ceil(width), height: Math.ceil(height)});
});

for (const button of buttons.children) {
  button.addEventListener('click', () => {
    if (question)
      app.send('bubble:choice', {id: question, choice: button.dataset.choice});
  });
}
