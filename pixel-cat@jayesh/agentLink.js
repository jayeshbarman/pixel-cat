import Gio from 'gi://Gio';

// The cat's link to its thinking part — the agent program in agent/ — over
// the session D-Bus. The agent may be missing, starting or restarting at any
// moment, so everything here is asynchronous and failure-tolerant: the shell
// never waits on it. Interface: see agent/dbusService.js (keep in step).
const BUS_NAME = 'io.github.jayesh.PixelCatAgent';
const OBJECT_PATH = '/io/github/jayesh/PixelCatAgent';
const IFACE_XML = `<node>
  <interface name="io.github.jayesh.PixelCatAgent1">
    <method name="Ask"><arg type="s" name="text" direction="in"/></method>
    <method name="Answer">
      <arg type="s" name="id" direction="in"/><arg type="s" name="choice" direction="in"/>
    </method>
    <method name="Reset"/>
    <signal name="Say"><arg type="s" name="text"/><arg type="s" name="kind"/></signal>
    <signal name="Confirm"><arg type="s" name="id"/><arg type="s" name="question"/></signal>
    <signal name="Settled"><arg type="s" name="id"/></signal>
    <property name="Status" type="s" access="read"/>
    <property name="Brain" type="s" access="read"/>
    <property name="SpentToday" type="d" access="read"/>
    <property name="DailyLimit" type="d" access="read"/>
  </interface>
</node>`;
const AgentProxy = Gio.DBusProxy.makeProxyWrapper(IFACE_XML);

// Why a question could not even be delivered.
export const UNDELIVERED = {
  'not-installed': "My thinking part isn't installed yet. In the pixel-cat folder, run: agent/install.sh",
  'no-answer': "My thinking part didn't answer. Check it with: systemctl --user status pixel-cat-agent",
  'not-ready': 'Still waking up... try again in a moment.',
};

export class AgentLink {
  // onSay(text, kind): the agent spoke.
  // onConfirm(id, question) / onSettled(id): it needs a yes or no / no longer.
  // onChange(): status, brain or usage changed (or the agent came or went).
  constructor({onSay, onConfirm, onSettled, onChange}) {
    this._onSay = onSay;
    this._onConfirm = onConfirm;
    this._onSettled = onSettled;
    this._onChange = onChange;
    this._proxy = null;
    this._signalIds = [];
    this._handlerIds = [];
    this._cancellable = new Gio.Cancellable();
    try {
      // Don't start the agent just because the shell started; a question will.
      new AgentProxy(Gio.DBus.session, BUS_NAME, OBJECT_PATH,
        (proxy, error) => this._onProxy(proxy, error),
        this._cancellable, Gio.DBusProxyFlags.DO_NOT_AUTO_START_AT_CONSTRUCTION);
    } catch (e) {
      console.warn(`[pixel-cat] no link to the agent: ${e}`);
    }
  }

  _onProxy(proxy, error) {
    if (this._cancellable.is_cancelled())
      return;
    if (error) {
      console.warn(`[pixel-cat] no link to the agent: ${error}`);
      return;
    }
    this._proxy = proxy;
    const listen = (name, handler) => this._signalIds.push(
      proxy.connectSignal(name, (p, sender, args) => {
        try {
          handler(...args);
        } catch (e) {
          console.warn(`[pixel-cat] agent ${name} failed: ${e}`);
        }
      }));
    listen('Say', (text, kind) => this._onSay?.(text, kind));
    listen('Confirm', (id, question) => this._onConfirm?.(id, question));
    listen('Settled', id => this._onSettled?.(id));
    this._handlerIds.push(
      proxy.connect('g-properties-changed', () => this._changed()),
      proxy.connect('notify::g-name-owner', () => this._changed()));
    this._changed();
  }

  _changed() {
    try {
      this._onChange?.();
    } catch (e) {
      console.warn(`[pixel-cat] agent update failed: ${e}`);
    }
  }

  get running() {
    return !!this._proxy?.g_name_owner;
  }

  // 'offline' | 'idle' | 'thinking'
  get status() {
    if (!this.running)
      return 'offline';
    return this._proxy.Status ?? 'idle';
  }

  // What the agent thinks with, e.g. "Claude Code login (Claude Max) · …".
  get brain() {
    return this.running ? this._proxy.Brain ?? null : null;
  }

  // {spent, limit} in US$, or null when unknown.
  get usage() {
    if (!this.running)
      return null;
    const spent = this._proxy.SpentToday;
    const limit = this._proxy.DailyLimit;
    return typeof spent === 'number' && typeof limit === 'number' ? {spent, limit} : null;
  }

  // The answer arrives later through onSay. If the question can't even be
  // delivered, onUndelivered gets one of the UNDELIVERED keys.
  ask(text, onUndelivered) {
    if (!this._proxy) {
      onUndelivered?.('not-ready');
      return;
    }
    // Calling the well-known name lets D-Bus start the agent if it isn't running.
    this._proxy.AskRemote(text, (result, error) => {
      if (!error || this._cancellable.is_cancelled())
        return;
      console.warn(`[pixel-cat] could not ask the agent: ${error}`);
      const missing = error.matches?.(Gio.DBusError, Gio.DBusError.SERVICE_UNKNOWN);
      onUndelivered?.(missing ? 'not-installed' : 'no-answer');
    });
  }

  // The human's answer to a Confirm: 'allow' | 'always' | 'deny'.
  answer(id, choice) {
    this._proxy?.AnswerRemote(id, choice, (result, error) => {
      if (error && !this._cancellable.is_cancelled())
        console.warn(`[pixel-cat] the answer did not arrive: ${error}`);
    });
  }

  reset() {
    this._proxy?.ResetRemote((result, error) => {
      if (error && !this._cancellable.is_cancelled())
        console.warn(`[pixel-cat] could not reset the chat: ${error}`);
    });
  }

  destroy() {
    this._cancellable.cancel();
    if (this._proxy) {
      for (const id of this._signalIds)
        this._proxy.disconnectSignal(id);
      for (const id of this._handlerIds)
        this._proxy.disconnect(id);
    }
    this._signalIds = [];
    this._handlerIds = [];
    this._proxy = null;
    this._onSay = this._onConfirm = this._onSettled = this._onChange = null;
  }
}
