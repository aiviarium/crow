// Electron main process for Sparrow desktop. The Go side (embedded hub, OIDC, saved hubs, settings) runs as a
// sidecar (sidecar/); this process owns the window, the system browser, single-instance and sparrow:// links, and
// relays the page's binding calls and the sidecar's events over Electron IPC.
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const os = require('node:os');
const { Sidecar } = require('./lib/sidecar');
const { registerProtocol } = require('./lib/protocol');
const { startUpdates } = require('./lib/updates');
const pkg = require('./package.json');

// Production builds (electron-builder sets sparrowProduction) have no devtools, like the Wails production tag.
const production = Boolean(pkg.sparrowProduction) || process.env.SPARROW_ELECTRON_PRODUCTION === '1';
// Tests run the window hidden.
const hidden = process.env.SPARROW_ELECTRON_HIDDEN === '1';
// npm run dev: the sidecar serves the web client from this directory, and the window reloads when it changes.
// Never in a production or packaged build.
const webDir = !production && !app.isPackaged && process.env.SPARROW_ELECTRON_WEB_DIR ? path.resolve(process.env.SPARROW_ELECTRON_WEB_DIR) : '';

// Our own data directory: never the Wails app's ~/.config/sparrow-desktop.
app.setPath('userData', process.env.SPARROW_ELECTRON_USER_DATA || path.join(app.getPath('appData'), 'sparrow-desktop-electron'));
const userData = app.getPath('userData');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, value) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2)); } catch {}
}

// Shell settings, separate from the Go side's config: electron-settings.json in the data directory.
const settingsFile = path.join(userData, 'electron-settings.json');
const settings = { webgpu: true, disableGpuSandbox: false, autoUpdate: true, ...readJSON(settingsFile, {}) };
if (process.env.SPARROW_ELECTRON_WEBGPU === '0') settings.webgpu = false;
if (process.env.SPARROW_ELECTRON_WEBGPU === '1') settings.webgpu = true;
if (process.env.SPARROW_ELECTRON_DISABLE_GPU_SANDBOX === '1') settings.disableGpuSandbox = true;
if (process.env.SPARROW_ELECTRON_DISABLE_GPU_SANDBOX === '0') settings.disableGpuSandbox = false;
if (process.env.SPARROW_ELECTRON_AUTO_UPDATE === '0') settings.autoUpdate = false;
if (!fs.existsSync(settingsFile)) writeJSON(settingsFile, { webgpu: true, disableGpuSandbox: false, autoUpdate: true });

// WebGPU is not on by default for every Linux GPU in Chromium. With the setting on (the default) it is forced on.
// On X11 that goes through Chromium's Vulkan feature. Native Wayland (the default on a Wayland session) refuses
// that feature and shows a blank window with it, so there WebGPU uses GL interop instead, as Vivaldi does with
// NVIDIA on Wayland.
function ozonePlatform() {
  const asked = app.commandLine.getSwitchValue('ozone-platform');
  if (asked) return asked;
  return process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland' ? 'wayland' : 'x11';
}
// Chromium reads one enable-features switch, so ours are merged with any given on the command line.
function enableFeatures(...names) {
  const given = app.commandLine.getSwitchValue('enable-features').split(',').filter(Boolean);
  app.commandLine.appendSwitch('enable-features', [...new Set([...given, ...names])].join(','));
}
if (settings.webgpu && process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  enableFeatures(ozonePlatform() === 'wayland' ? 'ForceEnableWebGpuInterop' : 'Vulkan');
}
// Some NVIDIA setups need the GPU process unsandboxed for WebGPU. It weakens isolation, so it is off by default.
if (settings.disableGpuSandbox) app.commandLine.appendSwitch('disable-gpu-sandbox');

const stateFile = path.join(userData, 'electron-state.json');

if (!app.requestSingleInstanceLock()) {
  // Another window of this app is open; it gets our sparrow:// link through 'second-instance'.
  app.quit();
} else {
  run();
}

function linkArg(argv) {
  return argv.find((a) => typeof a === 'string' && a.trim().startsWith('sparrow://'))?.trim() || '';
}

function sidecarArgs(argv) {
  const out = ['-config', path.join(userData, 'sparrow', 'config.json')];
  const state = readJSON(stateFile, {});
  if (Number.isInteger(state.port) && state.port > 1024) out.push('-listen', `127.0.0.1:${state.port}`);
  if (webDir) out.push('-web-dir', webDir);
  for (const a of argv) {
    if (a === '--recovery' || a === '-recovery') out.push('-recovery');
    for (const f of ['hub', 'token', 'root-key']) {
      if (a.startsWith(`--${f}=`)) out.push(`-${f}`, a.slice(f.length + 3));
    }
  }
  const link = linkArg(argv);
  if (link) out.push(link);
  return out;
}

function sidecarBin() {
  if (process.env.SPARROW_ELECTRON_SIDECAR) return process.env.SPARROW_ELECTRON_SIDECAR;
  const exe = process.platform === 'win32' ? 'sparrow-electron-sidecar.exe' : 'sparrow-electron-sidecar';
  if (app.isPackaged) return path.join(process.resourcesPath, exe);
  return path.join(__dirname, 'build', exe);
}

function run() {
  let sidecar = null;
  let appURL = '';
  let appOrigin = '';
  let win = null;
  let signinWin = null;
  let quitting = false;

  const isAppURL = (u) => { try { return new URL(u).origin === appOrigin; } catch { return false; } };
  const isWebURL = (u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };
  const openExternal = (u) => { if (isWebURL(u)) shell.openExternal(u).catch((e) => console.warn('openExternal failed:', e)); };

  function showWindow() {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    if (!hidden) win.show();
    win.focus();
  }

  function closeSignin() {
    if (signinWin && !signinWin.isDestroyed()) signinWin.close();
    signinWin = null;
  }

  function reloadApp() {
    closeSignin();
    if (win && !win.isDestroyed()) win.loadURL(appURL);
  }

  // Ctrl+Alt+Shift+R, caught before the page, on the app window and on a sign-in window alike (Wails KeyBindings).
  function escapeKey(event, input) {
    if (input.type === 'keyDown' && input.control && input.alt && input.shift && input.code === 'KeyR') {
      event.preventDefault();
      sidecar?.call('EscapeHotkey', []);
    }
  }

  // An in-window sign-in ("local" mode) opens the identity provider in its own window, without the preload and in
  // its own session, so remote content never runs where the bindings are. The sidecar reloads the app when the
  // sign-in finishes; the redirect back to the app origin closes this window too.
  function openSignin(url) {
    closeSignin();
    signinWin = new BrowserWindow({
      parent: win || undefined,
      width: 520,
      height: 720,
      show: !hidden,
      title: 'Sign in',
      autoHideMenuBar: true,
      backgroundColor: '#0c0c0c',
      webPreferences: {
        partition: 'persist:signin',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: !production,
      },
    });
    signinWin.setMenu(null);
    const back = (event, target) => {
      if (isAppURL(target)) { event.preventDefault(); reloadApp(); }
    };
    signinWin.webContents.on('will-navigate', back);
    signinWin.webContents.on('will-redirect', back);
    signinWin.webContents.on('before-input-event', escapeKey);
    signinWin.webContents.setWindowOpenHandler(({ url: u }) => { openExternal(u); return { action: 'deny' }; });
    signinWin.on('closed', () => { signinWin = null; });
    signinWin.loadURL(url);
  }

  function contextMenu(wc, params) {
    const items = [];
    if (params.misspelledWord) {
      for (const s of params.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
      items.push({ label: 'Add to dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) });
      items.push({ type: 'separator' });
    }
    if (params.linkURL && isWebURL(params.linkURL) && !isAppURL(params.linkURL)) {
      items.push({ label: 'Open link in browser', click: () => openExternal(params.linkURL) });
      items.push({ label: 'Copy link', click: () => require('electron').clipboard.writeText(params.linkURL) });
      items.push({ type: 'separator' });
    }
    const f = params.editFlags;
    if (params.isEditable) {
      items.push({ role: 'undo', enabled: f.canUndo }, { role: 'redo', enabled: f.canRedo }, { type: 'separator' });
      items.push({ role: 'cut', enabled: f.canCut }, { role: 'copy', enabled: f.canCopy }, { role: 'paste', enabled: f.canPaste });
      items.push({ role: 'pasteAndMatchStyle', enabled: f.canPaste }, { role: 'selectAll', enabled: f.canSelectAll });
    } else if (params.selectionText) {
      items.push({ role: 'copy', enabled: f.canCopy });
    }
    if (!production) {
      if (items.length) items.push({ type: 'separator' });
      items.push({ label: 'Inspect', click: () => wc.inspectElement(params.x, params.y) });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
  }

  function createWindow(methods) {
    win = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      title: 'Sparrow',
      backgroundColor: '#0c0c0c', // the page background, so the window opens dark
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
        devTools: !production,
        // A hidden test window would otherwise be throttled like a background tab.
        backgroundThrottling: !hidden,
        additionalArguments: [`--sparrow-methods=${methods.join(',')}`],
      },
    });
    win.setMenu(null);
    const wc = win.webContents;
    wc.on('before-input-event', (event, input) => {
      escapeKey(event, input);
      if (!production && input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.code === 'KeyI'))) {
        wc.toggleDevTools();
      }
    });
    // The window shows the app only. A sign-in page leaving the app goes to its own window; anything else opens
    // in the system browser.
    wc.on('will-navigate', (event, target) => {
      if (isAppURL(target)) return;
      event.preventDefault();
      if (isWebURL(target)) openSignin(target);
    });
    wc.on('will-redirect', (event, target) => { if (!isAppURL(target)) event.preventDefault(); });
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.setWindowOpenHandler(({ url: u }) => { openExternal(u); return { action: 'deny' }; });
    wc.on('context-menu', (_e, params) => contextMenu(wc, params));
    win.once('ready-to-show', () => { if (!hidden) win.show(); });
    win.on('closed', () => { win = null; closeSignin(); });
    win.loadURL(appURL);
  }

  app.on('second-instance', (_event, argv) => {
    const link = linkArg(argv);
    if (link) sidecar?.link(link); // the sidecar validates it, emits sparrow:link and asks to show the window
    showWindow();
  });

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (quitting || !sidecar || sidecar.exited) return;
    event.preventDefault();
    quitting = true;
    sidecar.stop().finally(() => app.quit());
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);

    // The installed app handles sparrow:// links: once per version and location, so a handler the person picks
    // later stays until the next update.
    const stamp = `${app.getVersion()} ${process.env.APPIMAGE || process.execPath}`;
    if (app.isPackaged && process.env.SPARROW_ELECTRON_REGISTER !== '0' && readJSON(stateFile, {}).protocolFor !== stamp) {
      const did = registerProtocol({ app, fs, path, execFile, env: process.env, platform: process.platform, home: os.homedir() });
      console.info(`sparrow:// links: ${did}`);
      writeJSON(stateFile, { ...readJSON(stateFile, {}), protocolFor: stamp });
    }
    startUpdates({ app, env: process.env, platform: process.platform, enabled: settings.autoUpdate });

    sidecar = new Sidecar(sidecarBin(), sidecarArgs(process.argv.slice(1)), {
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'SPARROW_DESKTOP_CONFIG')),
    });
    sidecar.on('event', (name, data) => {
      if (win && !win.isDestroyed()) win.webContents.send('sparrow:event', name, data);
    });
    sidecar.on('shell', (msg) => {
      if (msg.op === 'openURL') openExternal(msg.url);
      else if (msg.op === 'reload') reloadApp();
      else if (msg.op === 'show') showWindow();
    });
    sidecar.on('exit', (code) => {
      if (!quitting) {
        dialog.showErrorBox('Sparrow', `The Sparrow sidecar stopped (code ${code}).`);
        app.quit();
      }
    });

    let ready;
    try {
      ready = await sidecar.start();
    } catch (err) {
      dialog.showErrorBox('Sparrow could not start', String(err?.message || err));
      quitting = true;
      app.quit();
      return;
    }
    appURL = ready.url;
    appOrigin = new URL(appURL).origin;
    // Keep the origin (and with it the page's storage) the same next time, when the port is free.
    writeJSON(stateFile, { ...readJSON(stateFile, {}), port: Number(new URL(appURL).port) });

    // Bindings: only from the app window's own top frame on the app origin.
    ipcMain.handle('sparrow:call', (event, method, args) => {
      const frame = event.senderFrame;
      if (!win || event.sender !== win.webContents || !frame || frame.parent || !isAppURL(frame.url)) {
        return { error: 'not allowed' };
      }
      if (typeof method !== 'string' || !ready.methods.includes(method)) return { error: `unknown method ${method}` };
      return sidecar.call(method, Array.isArray(args) ? args : []);
    });

    // Permissions: the app's origin gets the harmless ones; everything else is refused.
    const allowed = new Set(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'notifications', 'pointerLock', 'keyboardLock', 'window-management']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(allowed.has(permission) && isAppURL(details.requestingUrl || wc.getURL()));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => allowed.has(permission) && origin === appOrigin);

    createWindow(ready.methods);
    if (webDir) watchWebDir();
  });

  // npm run dev rewrites the directory in bursts (tsc, the Solid pass, the runtime bundle), so wait for it to settle.
  function watchWebDir() {
    let timer = null;
    fs.watch(webDir, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!win || win.isDestroyed()) return;
        console.info('dev: web client changed, reloading the window');
        win.webContents.reloadIgnoringCache();
      }, 300);
    });
    console.info(`dev: serving the web client from ${webDir}, reloading on change`);
  }
}
