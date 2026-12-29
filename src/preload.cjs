// The only things the window can ask the app to do.
const { contextBridge, ipcRenderer } = require('electron');

const calls = ['ready', 'ask', 'stop', 'fresh', 'hear', 'save', 'answer', 'link', 'hide'];
const sends = ['solid', 'drag'];
const events = ['text', 'skill', 'confirm', 'notify', 'cursor', 'ears', 'listen', 'settings'];

contextBridge.exposeInMainWorld('app', {
  ...Object.fromEntries(calls.map((c) => [c, (...a) => ipcRenderer.invoke(c, ...a)])),
  ...Object.fromEntries(sends.map((c) => [c, (...a) => ipcRenderer.send(c, ...a)])),
  on: (event, fn) => { if (events.includes(event)) ipcRenderer.on(event, (_e, ...a) => fn(...a)); },
});
