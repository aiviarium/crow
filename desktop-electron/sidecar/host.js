// The page's host in the Electron window: window.sparrowHost calls the Go side's bindings through the preload's
// bridge (Electron IPC to the main process, then the sidecar's stdin). The Wails app serves desktop/host.js and a
// page serves packages/web/page/host.js in plain browsers; all three give the page the same methods.
const bridge = window.sparrowElectron;
if (!bridge) throw new Error('Sparrow: the Electron bridge is missing (preload did not run)');

const host = { desktop: true, shell: 'electron', on: (name, fn) => bridge.on(name, fn) };
for (const m of bridge.methods) {
  host[m] = async (...args) => {
    // Rejections are rebuilt here, so the page sees the Go error text as is (Electron would prefix it).
    const r = await bridge.call(m, args);
    if (r && typeof r.error === 'string') throw new Error(r.error);
    return r ? r.result : undefined;
  };
}
window.sparrowHost = host;
