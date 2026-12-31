// The only thing the cat's pages can reach: messages to and from the app.
const {contextBridge, ipcRenderer} = require('electron');

const CHANNEL = /^(cat|bubble|talk|setup):[a-z-]+$/;
const allowed = channel => {
  if (!CHANNEL.test(channel))
    throw new Error(`not a channel: ${channel}`);
  return channel;
};

contextBridge.exposeInMainWorld('app', {
  on: (channel, fn) => ipcRenderer.on(allowed(channel), (event, data) => fn(data)),
  send: (channel, data) => ipcRenderer.send(allowed(channel), data),
  ask: (channel, data) => ipcRenderer.invoke(allowed(channel), data),
});
