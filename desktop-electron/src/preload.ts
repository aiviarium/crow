// Preload of the app window (sandboxed, context-isolated). It gives the page one object, window.sparrowElectron,
// with the binding names, a call function and event subscription. /host.js turns it into window.sparrowHost.
import { contextBridge, ipcRenderer, webFrame } from 'electron';

const arg = process.argv.find((a) => a.startsWith('--sparrow-methods='));
const methods = Object.freeze(
  arg ? arg.slice('--sparrow-methods='.length).split(',').filter(Boolean) : [],
);

contextBridge.exposeInMainWorld('sparrowElectron', {
  methods,
  call: (method: string, args?: unknown[]) => {
    if (!methods.includes(method)) return Promise.resolve({ error: `unknown method ${method}` });
    return ipcRenderer.invoke('sparrow:call', method, Array.isArray(args) ? args : []);
  },
  on: (name: string, fn: (data: unknown) => void) => {
    const listener = (_ev: unknown, evName: string, data: unknown) => {
      if (evName === name) fn(data);
    };
    ipcRenderer.on('sparrow:event', listener);
    return () => ipcRenderer.removeListener('sparrow:event', listener);
  },
  // Spell checking: the words are checked here, in the page's own process; what is kept is the main process's.
  spelling: {
    misspelled: (word: string) => typeof word === 'string' && word.length < 100 && webFrame.isWordMisspelled(word),
    suggest: (word: string) => (typeof word === 'string' && word.length < 100 ? webFrame.getWordSuggestions(word).slice(0, 8) : []),
    state: () => ipcRenderer.invoke('spelling:state'),
    set: (patch: unknown) => ipcRenderer.invoke('spelling:set', patch),
    add: (word: string) => ipcRenderer.invoke('spelling:add', word),
  },
});
