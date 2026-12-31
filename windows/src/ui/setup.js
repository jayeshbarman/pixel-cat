// The setup window: `npm run brain` and `npm run mcp` as a form. The checking
// and saving happens in the app (src/setup.js); a saved key is never shown.
const $ = id => document.getElementById(id);
const form = $('setup');
let state = null;

const brain = () => form.elements.brain.value;

function say(message, ok = true) {
  $('message').textContent = message;
  $('message').className = ok ? '' : 'bad';
}

// Only the fields the chosen brain needs.
function showFields() {
  for (const el of form.querySelectorAll('[data-for]'))
    el.hidden = !el.dataset.for.split(' ').includes(brain());
  $('model').placeholder = brain() === 'custom' ? 'needed' : 'the usual one';
  $('keyHint').textContent = state.saved[brain()]
    ? 'A key is saved. Leave this empty to keep it.'
    : 'It is encrypted for your Windows account.';
}

function list(id, items, empty) {
  $(id).replaceChildren(...(items.length ? items : [empty]).map(item => {
    const li = document.createElement('li');
    li.append(item);
    return li;
  }));
}

function forgettable(tool) {
  const row = document.createElement('span');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Ask again';
  button.addEventListener('click', async () => {
    show(await app.ask('setup:forget', tool));
    say(`The cat will ask before using ${tool}.`);
  });
  row.append(`${tool} `, button);
  return row;
}

function show(next) {
  state = next;
  const c = state.config;
  form.elements.brain.value = c.brain || 'api-key';
  $('model').value = c.model;
  $('baseUrl').value = c.baseUrl;
  $('authHeader').value = c.authHeader;
  $('effort').replaceChildren(...state.efforts.map(e => new Option(e, e)));
  $('effort').value = c.effort;
  $('dailyUsd').value = c.dailyUsd;
  $('webTools').checked = c.webTools;
  $('note').textContent = state.note;
  $('key').value = '';
  list('allowed', c.alwaysAllow.map(forgettable), 'nothing');
  list('apps', state.apps.apps, state.apps.problem ?? 'none yet');
  showFields();
}

for (const radio of form.elements.brain) {
  radio.addEventListener('change', () => {
    // A model name belongs to the brain it was typed for.
    $('model').value = brain() === state.config.brain ? state.config.model : '';
    $('key').value = '';
    showFields();
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  $('save').disabled = true;
  say('Checking\u2026');
  try {
    const {result, state: next} = await app.ask('setup:save', {
      brain: brain(), key: $('key').value, model: $('model').value,
      baseUrl: $('baseUrl').value, authHeader: $('authHeader').value,
      effort: $('effort').value, dailyUsd: $('dailyUsd').value, webTools: $('webTools').checked,
    });
    if (result.ok)
      show(next);
    say(result.message, result.ok);
  } catch (e) {
    say(`That didn't work: ${e.message}`, false);
  } finally {
    $('save').disabled = false;
  }
});

$('clearKeys').addEventListener('click', async () => {
  show(await app.ask('setup:clear-keys'));
  say('The saved keys are gone.');
});
$('openApps').addEventListener('click', () => app.ask('setup:open-apps'));
$('reloadApps').addEventListener('click', async () => {
  show(await app.ask('setup:reload'));
  say(state.apps.problem ?? 'The cat uses the new list now.', !state.apps.problem);
});

app.ask('setup:load').then(first => {
  show(first);
  if (first.problem)
    say(first.problem, false);
});
