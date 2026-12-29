// The only things the window can ask the app to do.
const { contextBridge, ipcRenderer } = require('electron');

const calls = ['ready', 'ask', 'stop', 'fresh', 'hear', 'save', 'answer', 'undo', 'unwatch', 'link', 'hide', 'size', 'left', 'zoom', 'brain', 'note', 'openNote', 'day', 'tick', 'timers', 'stopTimer'];
const sends = ['solid', 'drag'];
const events = ['text', 'skill', 'confirm', 'notify', 'cursor', 'ears', 'listen', 'settings', 'seen', 'noted', 'watching', 'leaving', 'size', 'activity', 'changed'];

contextBridge.exposeInMainWorld('app', {
  ...Object.fromEntries(calls.map((c) => [c, (...a) => ipcRenderer.invoke(c, ...a)])),
  ...Object.fromEntries(sends.map((c) => [c, (...a) => ipcRenderer.send(c, ...a)])),
  on: (event, fn) => { if (events.includes(event)) ipcRenderer.on(event, (_e, ...a) => fn(...a)); },
});
