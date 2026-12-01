// Preload of the app window (sandboxed, context-isolated). It gives the page one object, window.sparrowElectron,
// with the binding names, a call function and event subscription. The sidecar's host.js turns it into
// window.sparrowHost. Nothing else from Electron or Node reaches the page.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--sparrow-methods='));
const methods = Object.freeze(arg ? arg.slice('--sparrow-methods='.length).split(',').filter(Boolean) : []);

contextBridge.exposeInMainWorld('sparrowElectron', {
  methods,
  call: (method, args) => {
    if (!methods.includes(method)) return Promise.resolve({ error: `unknown method ${method}` });
    return ipcRenderer.invoke('sparrow:call', method, Array.isArray(args) ? args : []);
  },
  on: (name, fn) => {
    const listener = (_ev, evName, data) => { if (evName === name) fn(data); };
    ipcRenderer.on('sparrow:event', listener);
    return () => ipcRenderer.removeListener('sparrow:event', listener);
  },
});
