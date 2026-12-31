// The agent's face on the session bus.
//
//   bus name   io.github.jayesh.PixelCatAgent
//   object     /io/github/jayesh/PixelCatAgent
//   interface  io.github.jayesh.PixelCatAgent1
//     Ask(s text)                       returns at once; the answer comes as Say
//     Answer(s id, s choice)            reply to Confirm: "allow" | "always" | "deny"
//     Reset()                           forget the current chat
//     signal Say(s text, s kind)        kind: "reply" | "problem"
//     signal Confirm(s id, s question)  may the cat do this? (a tool call)
//     signal Settled(s id)              that question was answered or expired
//     property Status s                 "idle" | "thinking"
//     property Brain s                  what it thinks with, for the menu
//     property SpentToday d             US$ spent today (pay-per-use brain)
//     property DailyLimit d             the daily cap in US$; 0 = none
//
// Keep the XML copy in pixel-cat@jayesh/agentLink.js in step with this.
import dbus from 'dbus-next';
import {MAX_INPUT_CHARS} from './mind.js';

const {Interface, ACCESS_READ} = dbus.interface;

export const BUS_NAME = 'io.github.jayesh.PixelCatAgent';
export const OBJECT_PATH = '/io/github/jayesh/PixelCatAgent';
export const INTERFACE = 'io.github.jayesh.PixelCatAgent1';

class AgentInterface extends Interface {
  // state: {brain(), spentToday(), dailyLimit()}
  constructor(mind, state) {
    super(INTERFACE);
    this._mind = mind;
    this._state = state;
  }

  get Status() {
    return this._mind.status;
  }

  get Brain() {
    return this._state.brain();
  }

  get SpentToday() {
    return this._state.spentToday();
  }

  get DailyLimit() {
    return this._state.dailyLimit();
  }

  Ask(text) {
    if (!text.trim())
      throw new dbus.DBusError(`${INTERFACE}.Error.Empty`, 'Nothing to say');
    if (text.length > MAX_INPUT_CHARS)
      throw new dbus.DBusError(`${INTERFACE}.Error.TooLong`,
        `Please keep it under ${MAX_INPUT_CHARS} characters`);
    this._mind.ask(text);   // answered later, through Say
  }

  Answer(id, choice) {
    if (!this._mind.answer(id, choice))
      throw new dbus.DBusError(`${INTERFACE}.Error.Settled`, 'That question is no longer open');
  }

  Reset() {
    this._mind.reset();
  }

  Say(text, kind) {
    return [text, kind];
  }

  Confirm(id, question) {
    return [id, question];
  }

  Settled(id) {
    return id;
  }
}

AgentInterface.configureMembers({
  properties: {
    Status: {signature: 's', access: ACCESS_READ},
    Brain: {signature: 's', access: ACCESS_READ},
    SpentToday: {signature: 'd', access: ACCESS_READ},
    DailyLimit: {signature: 'd', access: ACCESS_READ},
  },
  methods: {
    Ask: {inSignature: 's'},
    Answer: {inSignature: 'ss'},
    Reset: {},
  },
  signals: {
    Say: {signature: 'ss'},
    Confirm: {signature: 'ss'},
    Settled: {signature: 's'},
  },
});

// Exports the object, then takes the well-known name (so a client that sees
// the name always finds the object). Rejects if another agent owns the name.
export async function startService({mind, state, onLost}) {
  const bus = dbus.sessionBus();
  bus.on('error', err => onLost?.(err));
  // A bus that simply goes away (the session ended) arrives as 'end' on the
  // underlying connection, which the bus object doesn't pass on.
  bus._connection?.on?.('end', () => onLost?.(new Error('the session bus closed')));
  const iface = new AgentInterface(mind, state);
  bus.export(OBJECT_PATH, iface);
  const reply = await bus.requestName(BUS_NAME, dbus.NameFlag.DO_NOT_QUEUE);
  if (reply !== dbus.RequestNameReply.PRIMARY_OWNER) {
    bus.disconnect();
    throw new Error(`${BUS_NAME} is already taken — is another agent running?`);
  }
  const changed = props => Interface.emitPropertiesChanged(iface, props);
  return {
    say: (text, kind) => iface.Say(text, kind),
    confirm: (id, question) => iface.Confirm(id, question),
    settled: id => iface.Settled(id),
    statusChanged: () => changed({Status: mind.status}),
    brainChanged: () => changed({Brain: state.brain()}),
    usageChanged: () => changed({SpentToday: state.spentToday()}),
    close: () => bus.disconnect(),
  };
}
