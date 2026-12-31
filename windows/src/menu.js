// The tray menu as plain data, so it can be tested without a screen. It mirrors
// pixel-cat@jayesh/indicator.js item for item; tray.js turns it into a real
// menu. Only 'setup' (instead of `npm run brain`) and 'quit' are Windows' own.
const DELAYS = [
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes'],
  [600, '10 minutes'],
];
const MODES = [
  ['chase', 'Chase cursor'],
  ['ahead', 'Stay ahead (shy)'],
];
const AWAKE = [
  ['off', 'Off'],
  ['playing', 'While playing'],
  ['always', 'Always'],
];
const SPEEDS = [
  ['calm', 'Calm'],
  ['normal', 'Normal'],
  ['zoomies', 'Zoomies'],
];
const SIZES = [
  [1, 'Small'],
  [2, 'Medium'],
  [3, 'Large'],
];
const SEPARATOR = {type: 'separator'};

// shortcut: the talk shortcut if Windows let us have it, else null.
export function menuModel(settings, {shortcut = null} = {}) {
  const on = settings.get('enabled');
  const toggle = (key, title) =>
    ({type: 'switch', key, title, label: title, checked: settings.get(key)});
  const choice = (key, title, choices) => {
    const current = settings.get(key);
    const options = choices.map(([value, label]) => ({value, label, checked: value === current}));
    const active = options.find(o => o.checked);
    return {type: 'choice', key, title, options, label: active ? `${title}: ${active.label}` : title};
  };
  const action = (id, label) => ({type: 'action', id, label, enabled: true});

  const talk = action('talk', on ? 'Talk to the cat\u2026' : 'Turn the cat on to talk');
  talk.enabled = on;
  if (shortcut)
    talk.accelerator = shortcut;

  return [
    talk,
    SEPARATOR,
    toggle('enabled', 'Cat enabled'),
    choice('mode', 'Behaviour', MODES),
    SEPARATOR,
    toggle('play-enabled', 'Play with cursor when idle'),
    choice('play-idle-delay', 'Start playing after', DELAYS),
    choice('keep-awake', 'Keep screen awake', AWAKE),
    toggle('avoid-text', 'Avoid text areas'),
    SEPARATOR,
    choice('speed', 'Speed', SPEEDS),
    choice('size', 'Size', SIZES),
    SEPARATOR,
    action('come', 'Come here'),
    action('nap', 'Take a nap'),
    action('newChat', 'Start a new chat'),
    SEPARATOR,
    action('setup', "The cat's brain\u2026"),
    action('quit', 'Quit'),
  ];
}
