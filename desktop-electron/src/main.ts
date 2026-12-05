// Electron main process for Crow desktop. App logic lives here; the Go sidecar runs only the local hub.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  type Input,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  safeStorage,
  session,
  shell,
  type WebContents,
} from 'electron';
import { DesktopApp, HOST_METHODS, type HostMethod } from './app';
import { registerProtocol } from './protocol';
import { safeStorageBox } from './secrets';
import { Sidecar } from './sidecar';
import { createSpelling, type SpellingSettings } from './spelling';
import type { CLIFlags } from './types';
import { startUpdates } from './updates';
import { startWebServer, type WebServer } from './web';

const pkgPath = path.resolve(__dirname, '..', '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { crowProduction?: boolean };

const production = Boolean(pkg.crowProduction) || process.env.CROW_ELECTRON_PRODUCTION === '1';
const hidden = process.env.CROW_ELECTRON_HIDDEN === '1';
const devWebDir =
  !production && !app.isPackaged && process.env.CROW_ELECTRON_WEB_DIR
    ? path.resolve(process.env.CROW_ELECTRON_WEB_DIR)
    : '';

app.setPath(
  'userData',
  process.env.CROW_ELECTRON_USER_DATA || path.join(app.getPath('appData'), 'crow-desktop-electron'),
);
const userData = app.getPath('userData');

function readJSON<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJSON(file: string, value: unknown): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
  } catch {}
}

interface ElectronSettings {
  webgpu: boolean;
  disableGpuSandbox: boolean;
  autoUpdate: boolean;
  spelling?: SpellingSettings;
}

interface ElectronState {
  port?: number;
  protocolFor?: string;
}

const settingsFile = path.join(userData, 'electron-settings.json');
const settings: ElectronSettings = {
  webgpu: true,
  disableGpuSandbox: false,
  autoUpdate: true,
  ...readJSON<Partial<ElectronSettings>>(settingsFile, {}),
};
if (process.env.CROW_ELECTRON_WEBGPU === '0') settings.webgpu = false;
if (process.env.CROW_ELECTRON_WEBGPU === '1') settings.webgpu = true;
if (process.env.CROW_ELECTRON_DISABLE_GPU_SANDBOX === '1') settings.disableGpuSandbox = true;
if (process.env.CROW_ELECTRON_DISABLE_GPU_SANDBOX === '0') settings.disableGpuSandbox = false;
if (process.env.CROW_ELECTRON_AUTO_UPDATE === '0') settings.autoUpdate = false;
if (!fs.existsSync(settingsFile)) {
  writeJSON(settingsFile, { webgpu: true, disableGpuSandbox: false, autoUpdate: true });
}

function ozonePlatform(): string {
  const asked = app.commandLine.getSwitchValue('ozone-platform');
  if (asked) return asked;
  return process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland' ? 'wayland' : 'x11';
}

function enableFeatures(...names: string[]): void {
  const given = app.commandLine.getSwitchValue('enable-features').split(',').filter(Boolean);
  app.commandLine.appendSwitch('enable-features', [...new Set([...given, ...names])].join(','));
}

if (settings.webgpu && process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  enableFeatures(ozonePlatform() === 'wayland' ? 'ForceEnableWebGpuInterop' : 'Vulkan');
}
if (settings.disableGpuSandbox) {
  app.commandLine.appendSwitch('disable-gpu-sandbox');
}

const stateFile = path.join(userData, 'electron-state.json');

function linkArg(argv: string[]): string {
  return argv.find((a) => typeof a === 'string' && a.trim().startsWith('sparrow://'))?.trim() || '';
}

function parseCLIFlags(argv: string[], initialLink: string): CLIFlags {
  const flags: CLIFlags = {
    configPath: path.join(userData, 'sparrow', 'config.json'),
    connectUri: linkArg(argv) || initialLink,
    shippedRoutes: process.env.CROW_SHIPPED_ROUTES,
  };
  for (const a of argv) {
    if (a === '--recovery' || a === '-recovery') flags.recovery = true;
    if (a === '--no-publish' || a === '-no-publish') flags.noPublish = true;
    if (a.startsWith('--hub=')) flags.hubUrl = a.slice('--hub='.length);
    if (a.startsWith('--token=')) flags.token = a.slice('--token='.length);
    if (a.startsWith('--root-key=')) flags.rootKey = a.slice('--root-key='.length);
  }
  return flags;
}

function sidecarBin(): string {
  if (process.env.CROW_ELECTRON_SIDECAR) return process.env.CROW_ELECTRON_SIDECAR;
  const exe = process.platform === 'win32' ? 'crow-electron-sidecar.exe' : 'crow-electron-sidecar';
  if (app.isPackaged) return path.join(process.resourcesPath, exe);
  return path.resolve(__dirname, '..', exe);
}

function resolveWebDir(): { dir: string; live: boolean } {
  if (devWebDir) return { dir: devWebDir, live: true };
  if (app.isPackaged) return { dir: path.join(process.resourcesPath, 'web'), live: false };
  return { dir: path.resolve(__dirname, '..', '..', '..', 'packages', 'web', 'dist'), live: false };
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  run();
}

function run(): void {
  let sidecar: Sidecar | null = null;
  let webServer: WebServer | null = null;
  let desktopApp: DesktopApp | null = null;
  let pendingOpenURL = '';
  let appURL = '';
  let appOrigin = '';
  let win: BrowserWindow | null = null;
  let signinWin: BrowserWindow | null = null;
  let quitting = false;
  const programmaticClose = new WeakSet<BrowserWindow>();

  const isAppURL = (u: string) => {
    try {
      return new URL(u).origin === appOrigin;
    } catch {
      return false;
    }
  };
  const isWebURL = (u: string) => {
    try {
      const proto = new URL(u).protocol;
      return proto === 'http:' || proto === 'https:';
    } catch {
      return false;
    }
  };
  const openExternal = (u: string) => {
    if (isWebURL(u)) {
      shell.openExternal(u).catch((e) => console.warn('openExternal failed:', e));
    }
  };

  function showWindow(): void {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    if (!hidden) win.show();
    win.focus();
  }

  // closeSignin closes the sign-in window on the app's own account (a sign-in that ended, a reload). A window the
  // person closes themselves ends the sign-in instead, see openSignin.
  function closeSignin(): void {
    const w = signinWin;
    signinWin = null;
    if (w && !w.isDestroyed()) {
      programmaticClose.add(w);
      w.close();
    }
  }

  function reloadApp(): void {
    closeSignin();
    if (win && !win.isDestroyed()) void win.loadURL(appURL);
  }

  function escapeKey(event: Electron.Event, input: Input): void {
    if (input.type === 'keyDown' && input.control && input.alt && input.shift && input.code === 'KeyR') {
      event.preventDefault();
      desktopApp?.EscapeHotkey();
    }
  }

  function openSignin(url: string): void {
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
    const back = (event: Electron.Event, target: string) => {
      if (isAppURL(target)) {
        event.preventDefault();
        reloadApp();
      } else if (!isWebURL(target)) {
        event.preventDefault();
      }
    };
    signinWin.webContents.on('will-navigate', back);
    signinWin.webContents.on('will-redirect', back);
    signinWin.webContents.on('before-input-event', escapeKey);
    signinWin.webContents.setWindowOpenHandler(({ url: u }) => {
      openExternal(u);
      return { action: 'deny' };
    });
    const w = signinWin;
    w.on('closed', () => {
      if (signinWin === w) signinWin = null;
      if (programmaticClose.has(w) || quitting) return;
      // The person closed the window: the sign-in is over, so its callback server stops and the app comes back from
      // the sign-in it was waiting on.
      desktopApp?.CancelOIDCLogin();
      if (win && !win.isDestroyed()) void win.loadURL(appURL);
    });
    void w.loadURL(url);
  }

  function contextMenu(wc: WebContents, params: Electron.ContextMenuParams): void {
    const items: MenuItemConstructorOptions[] = [];
    if (params.misspelledWord) {
      for (const s of params.dictionarySuggestions.slice(0, 5)) {
        items.push({ label: s, click: () => wc.replaceMisspelling(s) });
      }
      items.push({
        label: 'Add to dictionary',
        click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      items.push({ type: 'separator' });
    }
    if (params.linkURL && isWebURL(params.linkURL) && !isAppURL(params.linkURL)) {
      items.push({ label: 'Open link in browser', click: () => openExternal(params.linkURL) });
      items.push({ label: 'Copy link', click: () => clipboard.writeText(params.linkURL) });
      items.push({ type: 'separator' });
    }
    const f = params.editFlags;
    if (params.isEditable) {
      items.push(
        { role: 'undo', enabled: f.canUndo },
        { role: 'redo', enabled: f.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: f.canCut },
        { role: 'copy', enabled: f.canCopy },
        { role: 'paste', enabled: f.canPaste },
        { role: 'pasteAndMatchStyle', enabled: f.canPaste },
        { role: 'selectAll', enabled: f.canSelectAll },
      );
    } else if (params.selectionText) {
      items.push({ role: 'copy', enabled: f.canCopy });
    }
    if (!production) {
      if (items.length) items.push({ type: 'separator' });
      items.push({ label: 'Inspect', click: () => wc.inspectElement(params.x, params.y) });
    }
    if (items.length) {
      Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
    }
  }

  function createWindow(methods: readonly string[]): void {
    win = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      title: 'Crow',
      backgroundColor: '#0c0c0c',
      autoHideMenuBar: true,
      // No frame and no window buttons: the shell's app bar is the title bar, dragged by its empty parts. macOS keeps
      // its traffic lights, drawn over the bar's start.
      titleBarStyle: 'hidden',
      ...(process.platform === 'darwin' ? { titleBarOverlay: true } : {}),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
        devTools: !production,
        backgroundThrottling: !hidden,
        additionalArguments: [`--sparrow-methods=${methods.join(',')}`],
      },
    });
    win.setMenu(null);
    const wc = win.webContents;
    wc.on('before-input-event', (event, input) => {
      escapeKey(event, input);
      if (
        !production &&
        input.type === 'keyDown' &&
        (input.key === 'F12' || (input.control && input.shift && input.code === 'KeyI'))
      ) {
        wc.toggleDevTools();
      }
    });
    wc.on('will-navigate', (event, target) => {
      if (isAppURL(target)) return;
      event.preventDefault();
      // Only the sign-in the app started opens in the sign-in window; any other link leaves for the system browser,
      // not into a window that keeps the identity provider's cookies.
      if (desktopApp?.isOIDCAuthURL(target)) openSignin(target);
      else openExternal(target);
    });
    wc.on('will-redirect', (event, target) => {
      if (!isAppURL(target)) event.preventDefault();
    });
    wc.on('will-attach-webview', (event) => event.preventDefault());
    wc.setWindowOpenHandler(({ url: u }) => {
      openExternal(u);
      return { action: 'deny' };
    });
    wc.on('context-menu', (_e, params) => contextMenu(wc, params));
    win.once('ready-to-show', () => {
      if (!hidden) win?.show();
    });
    win.on('closed', () => {
      win = null;
      closeSignin();
    });
    void win.loadURL(appURL);
  }

  app.on('open-url', (event, uri) => {
    event.preventDefault();
    if (desktopApp) {
      desktopApp.openLink(uri);
    } else if (uri.trim().startsWith('sparrow://')) {
      pendingOpenURL = uri.trim();
    }
  });

  app.on('second-instance', (_event, argv) => {
    const link = linkArg(argv);
    if (link) desktopApp?.openLink(link);
    showWindow();
  });

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (quitting) return;
    if ((!sidecar || sidecar.exited) && !webServer) return;
    event.preventDefault();
    quitting = true;
    desktopApp?.shutdown();
    Promise.allSettled([webServer?.close() ?? Promise.resolve(), sidecar?.stop() ?? Promise.resolve()]).finally(() =>
      app.quit(),
    );
  });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);

    const stamp = `${app.getVersion()} ${process.env.APPIMAGE || process.execPath}`;
    if (
      app.isPackaged &&
      process.env.CROW_ELECTRON_REGISTER !== '0' &&
      readJSON<ElectronState>(stateFile, {}).protocolFor !== stamp
    ) {
      const did = registerProtocol({
        app,
        fs,
        path,
        execFile,
        env: process.env,
        platform: process.platform,
        home: os.homedir(),
      });
      console.info(`sparrow:// links: ${did}`);
      writeJSON(stateFile, { ...readJSON<ElectronState>(stateFile, {}), protocolFor: stamp });
    }
    startUpdates({ app, env: process.env, platform: process.platform, enabled: settings.autoUpdate });

    const flags = parseCLIFlags(process.argv.slice(1), pendingOpenURL);
    desktopApp = new DesktopApp(flags, { secrets: safeStorageBox(safeStorage) });
    desktopApp.setShell({
      openURL: openExternal,
      emit: (name, data) => {
        if (win && !win.isDestroyed()) win.webContents.send('sparrow:event', name, data);
      },
      reloadApp,
      showWindow,
    });
    const cfg = desktopApp.prepareConfig();
    const locked = desktopApp.keychainLocked();
    if (locked > 0) {
      void dialog.showMessageBox({
        type: 'warning',
        message: 'The system keychain is unavailable',
        detail: `${locked} saved sign-in${locked === 1 ? ' is' : 's are'} kept but cannot be read until the keychain is unlocked. Unlock it and restart Crow to use ${locked === 1 ? 'it' : 'them'}.`,
      });
    }

    const { dir: webDir, live } = resolveWebDir();
    const state = readJSON<ElectronState>(stateFile, {});
    try {
      webServer = await startWebServer({ webDir, port: state.port, live });
    } catch (err) {
      dialog.showErrorBox('Crow could not start', String(err instanceof Error ? err.message : err));
      quitting = true;
      app.quit();
      return;
    }
    appURL = webServer.url;
    appOrigin = new URL(appURL).origin;
    writeJSON(stateFile, { ...readJSON<ElectronState>(stateFile, {}), port: webServer.port });

    sidecar = new Sidecar(sidecarBin(), {
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CROW_DESKTOP_CONFIG')),
      onTokenRequest: (linkId, force) => desktopApp!.handleTokenRequest(linkId, force),
    });
    desktopApp.setSidecar(sidecar);
    sidecar.on('userLinkState', (ev) => desktopApp?.onUserLinkState(ev));
    sidecar.on('exit', (code) => {
      if (!quitting) {
        dialog.showErrorBox('Crow', `The Crow sidecar stopped (code ${code}).`);
        app.quit();
      }
    });

    try {
      const local = await sidecar.start({
        dataDir: cfg.dataDir,
        modulesDir: cfg.modulesDir,
        // The interface documents the web build ships, so the local hub passes on the claims of remote facets.
        interfacesDir: path.join(webDir, 'interfaces'),
        principal: cfg.principal,
        rootKeys: cfg.rootKeys,
        peers: cfg.peers,
        publish: !flags.noPublish,
      });
      desktopApp.setLocalHubInfo(local);
    } catch (err) {
      dialog.showErrorBox('Crow could not start', String(err instanceof Error ? err.message : err));
      quitting = true;
      await webServer.close().catch(() => {});
      app.quit();
      return;
    }

    void desktopApp.startBackgroundTasks();

    ipcMain.handle('sparrow:call', async (event, method, args) => {
      const frame = event.senderFrame;
      if (!win || event.sender !== win.webContents || !frame || frame.parent || !isAppURL(frame.url)) {
        return { error: 'not allowed' };
      }
      if (typeof method !== 'string' || !HOST_METHODS.includes(method as HostMethod)) {
        return { error: `unknown method ${method}` };
      }
      try {
        const result = await desktopApp!.dispatch(method, Array.isArray(args) ? args : []);
        return { result: result ?? null };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    });

    const spelling = createSpelling({
      session: session.defaultSession,
      saved: settings.spelling,
      // The file is read again so a setting an environment variable overrode isn't written as the person's.
      save: (s) => writeJSON(settingsFile, { ...readJSON<Partial<ElectronSettings>>(settingsFile, {}), spelling: s }),
    });
    spelling.apply();
    const fromPage = (event: Electron.IpcMainInvokeEvent): boolean => {
      const frame = event.senderFrame;
      return !!win && event.sender === win.webContents && !!frame && !frame.parent && isAppURL(frame.url);
    };
    ipcMain.handle('spelling:state', (event) => (fromPage(event) ? spelling.state() : null));
    ipcMain.handle('spelling:set', (event, patch) => (fromPage(event) ? spelling.set(patch) : null));
    ipcMain.handle('spelling:add', (event, word) => fromPage(event) && spelling.add(word));

    const allowed = new Set([
      'clipboard-sanitized-write',
      'clipboard-read',
      'fullscreen',
      'notifications',
      'pointerLock',
      'keyboardLock',
      'window-management',
    ]);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(allowed.has(permission) && isAppURL(details.requestingUrl || wc.getURL()));
    });
    session.defaultSession.setPermissionCheckHandler(
      (_wc, permission, origin) => allowed.has(permission) && origin === appOrigin,
    );

    createWindow(HOST_METHODS);
    if (live) watchWebDir(webDir);
  });

  function watchWebDir(dir: string): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    fs.watch(dir, { recursive: true }, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!win || win.isDestroyed()) return;
        console.info('dev: web client changed, reloading the window');
        win.webContents.reloadIgnoringCache();
      }, 300);
    });
    console.info(`dev: serving the web client from ${dir}, reloading on change`);
  }
}
