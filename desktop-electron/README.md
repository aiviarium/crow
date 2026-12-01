# Sparrow Desktop (Electron)

The primary desktop app, and the one we test against. It shows the web client in Chromium and runs the Go side
(`desktop/core`: the embedded hub, peers, sign-in, saved hubs, settings, trust) as a sidecar. The Wails app in
`../desktop` is the slim variant on the system webview, with the same core; see `../plans/desktop.md`.

- Electron **45.5.0** (Chromium **156.0.8078.109**, Node 24), pinned in `package.json`.
- The Go side runs as a sidecar process: `sidecar/`, a thin wrapper over `desktop/core`, the package the Wails app
  uses too.

## Run it

Needs Go and Node. From the repository root:

```sh
bun install && bun run desktop-web          # at the repository root: Crow's web client into desktop/webdist/dist
cd desktop-electron && npm ci && npm start
```

`npm start` builds the sidecar into `build/` and starts Electron from `node_modules`. `npm ci` runs Electron's
install script, which downloads the Electron binary (approved in `package.json` under `allowScripts`). The web client
is `desktop/webdist/dist`, which the sidecar embeds and nobody commits. To see a client change, use `npm run dev`.

It can run next to the Wails app:

| | Electron (`desktop-electron/`, primary) | Wails (`desktop/`, slim) |
|---|---|---|
| Config and tokens | `~/.config/sparrow-desktop-electron/sparrow/` (`SPARROW_DESKTOP_CONFIG` is ignored) | `~/.config/sparrow-desktop/` (or `SPARROW_DESKTOP_CONFIG`) |
| Browser profile | `~/.config/sparrow-desktop-electron/` | WebKit's |
| Single instance | Electron's lock on its own data directory | `dev.aiviarium.sparrow.desktop` |
| Hub for local programs (`client.LocalHubPath`) | always published (`"app": "electron"`) | published only while no Electron app is running; takes over within 10 s once it quits |
| `sparrow://` links | claimed when installed | declared only in its macOS bundle; not registered on Linux or Windows |

Saved hubs are not shared and nothing is imported from the Wails app: sign in again in the Electron app.
`--no-publish` on the sidecar keeps its hub unpublished.

Options: `--recovery`, `--hub=<url>`, `--token=<token>`, `--root-key=<hex>` and a `sparrow://` link, passed after
`npm start --`. `SPARROW_ELECTRON_USER_DATA` moves the data directory.

### Working on the web client

```sh
npm run dev
```

`npm run dev` runs `packages/kit` and `packages/shell` in `tsc --watch`, builds the integrations once if they have no
build, assembles the page into `build/web` with `packages/web/build.mjs --out`, and starts the app with the sidecar
serving that directory (`-web-dir`) instead of the embedded copy. A saved change is in the window in about a second;
it reloads on its own, also after `bun run build` in an integration. Go changes still need a restart. Run
`bun install` at the repository root once.

### Other scripts

- `npm run start:prod`: as `start`, with devtools off.
- `npm test`: the sidecar's Go tests, the unit tests, then the smoke test.
- `npm run pack`: a directory build in `dist/linux-unpacked/` (run `dist/linux-unpacked/sparrow-desktop-electron`).
- `npm run dist:linux`, `dist:mac`, `dist:win`: the installers, below.

## Packaging and updates

electron-builder makes, in `dist/`, named `sparrow-desktop-<version>-<os>-<arch>.<ext>`:

- Linux: AppImage, deb and rpm, x64 and arm64 (`npm run dist:linux`; rpm needs `rpmbuild`)
- macOS: dmg, x64 and arm64 (`npm run dist:mac`, on a Mac)
- Windows: an NSIS installer, x64 (`npm run dist:win`)

`scripts/build-sidecar.mjs` cross-builds the sidecar into `build/<os>-<arch>/` for each target (Go, no cgo), and the
package carries it in its resources. CI builds all three on every push; a `v*` tag puts them, with the
`latest*.yml` files, on the GitHub release (`.github/workflows/release.yml`).

**Unsigned for now.** Signing and notarization need release secrets that don't exist yet; the TODOs in
`release.yml`, `package.json` (`mac.identity`) and `lib/updates.js` say what to add. Until then Windows shows
SmartScreen's warning and macOS needs right-click, Open.

**Auto-update** (`lib/updates.js`, electron-updater): Windows and AppImage builds check the GitHub releases at start
and every six hours, download a newer version and install it when the app quits. deb and rpm are updated by the
package manager; macOS waits for signing, since Squirrel.Mac installs only signed updates. `"autoUpdate": false` in
`electron-settings.json` (or `SPARROW_ELECTRON_AUTO_UPDATE=0`) turns it off.

**`sparrow://` links** (`lib/protocol.js`): an installed build makes itself the handler once per version and
location: `setAsDefaultProtocolClient` on Windows and macOS, `xdg-mime` with the package's
`sparrow-desktop-electron.desktop` for deb and rpm, and for an AppImage a desktop entry for its path under
`~/.local/share/applications`. A development run (`electron .`) never registers. `SPARROW_ELECTRON_REGISTER=0`
skips it.

## How the bindings travel

```
page ── window.sparrowHost (sidecar's host.js)
     ── window.sparrowElectron (preload.js, contextBridge)
     ── ipcRenderer.invoke('sparrow:call')  →  main.js
     ── sidecar stdin: {"type":"call","id":1,"method":"HubConfig","args":[]}
     ── core.App.HubConfig()  →  stdout: {"type":"result","id":1,"result":{...}}
```

- **Transport: Electron IPC through the preload, then the sidecar's stdin and stdout** (newline-delimited JSON, see
  `sidecar/main.go`). There is no binding listener on the network, so no token is needed: only the main process
  holds the pipes.
- The sidecar calls `core.App`'s exported methods by name with JSON arguments, the way Wails' `Call.ByName` does, so
  the method list, argument types and results are the same in both shells. The list goes from the sidecar's ready
  line to the preload, and `main.js` only accepts those names, from the app window's top frame on the app origin.
- A Go error reaches the page as `new Error(<Go error text>)`, unchanged (the UI checks some of them, for example
  `sign-in cancelled`).
- Events (`sparrow:link`, `sparrow:userlink`) go the other way: stdout, `webContents.send('sparrow:event')`, the
  preload, and `sparrowHost.on`.
- What `core.App` asks of its window (`core.Shell`: open the browser, reload, show the window) arrives at
  `main.js` as `{"type":"shell"}` lines.

The page is Crow's web client (`packages/web`, embedded from `desktop/webdist`); the sidecar serves it on loopback with its own `/host.js`, as the Wails
app does. The page does not know which shell it is in.

### Lifecycle

`main.js` starts the sidecar, waits for its `ready` line (30 s), then opens the window at the URL it gives. On quit
it closes the sidecar's stdin (the sidecar shuts the hub down) and terminates it after 5 s if it is still running.
The page's port is kept in `electron-state.json` and asked for again, so the origin (and the page's storage) stays the
same between launches when the port is free.

## What's different from the Wails app

- **WebTransport: native.** Chromium has WebTransport, so the page connects with it directly, to the embedded hub
  (with the pinned certificate hash) and to remote hubs. The status bar shows `WT`. The Go WTBridge is still bound
  (`EnsureWTBridge`) and the page falls back to it whenever `window.WebTransport` is missing, as in WebKit.
- **WebGPU.** `navigator.gpu` is there, and with the setting `"webgpu": true` (the default) the app forces it on for
  GPUs Chromium has not allowed yet, with `--enable-unsafe-webgpu` and one more feature:
  - on native Wayland (the default on a Wayland session): `ForceEnableWebGpuInterop`, as Vivaldi does with NVIDIA
    on Wayland. Chromium's `Vulkan` feature is not used there: Wayland refuses it and the window stays blank.
  - on X11 (`npm start -- --ozone-platform=x11`, or an X11 session): Chromium's `Vulkan` feature.

  `"disableGpuSandbox": true` adds `--disable-gpu-sandbox`. It is off by default because it weakens the GPU
  process's isolation; some NVIDIA setups need it for WebGPU, as the Vivaldi on the machine this was written on
  runs with it. Both settings are in `~/.config/sparrow-desktop-electron/electron-settings.json`;
  `SPARROW_ELECTRON_WEBGPU` and `SPARROW_ELECTRON_DISABLE_GPU_SANDBOX` (`0` or `1`) override them. Chromium logs
  "'--ozone-platform=wayland' is not compatible with Vulkan" when its GPU process starts on Wayland whatever the
  switches are; it does not mean WebGPU is off. `node test/gpu-check.mjs [--ozone-platform=x11]` prints the
  platform, the switches, the GPU status and the adapter.
- **Context menu.** Chromium in Electron has none by default; `main.js` adds one: spelling suggestions, cut, copy,
  paste, select all, links, and Inspect in development builds.
- **In-window sign-in** (`oidcBrowser: "local"`) opens the identity provider in a separate window without the
  preload and in its own session, so remote pages never run where the bindings are. It closes when the sign-in
  returns to the app. The system-browser sign-in (default) uses `shell.openExternal`.
- **Ctrl+Alt+Shift+R** is caught in `before-input-event` on both windows and calls `EscapeHotkey`, as the Wails key
  binding does.
- **sparrow:// links.** A second launch with a link hands it to the running window (`second-instance`), and the
  sidecar emits `sparrow:link` as the Wails app does. An installed build registers as the handler (above).
- **No menu bar.** Edit shortcuts work without one. F12 or Ctrl+Shift+I opens devtools in development builds.

## Security

- The window: `contextIsolation`, `sandbox`, no `nodeIntegration`, `webSecurity`; the preload exposes only
  `sparrowElectron` (binding names, `call`, `on`). No `<webview>`, no new windows (links go to the system browser),
  and navigation away from the app origin is refused.
- CSP on every page the sidecar serves: `default-src 'none'`; scripts from the origin, the hashes of the page's inline
  scripts (computed at start), `blob:` (the hull imports hash-verified web modules from `blob:` URLs, as in the Wails
  app) and `'wasm-unsafe-eval'`; connections to loopback and to `https:`/`wss:` hubs; `object-src 'none'`,
  `base-uri 'none'`, `frame-ancestors 'none'`.
- Permissions: the app origin gets clipboard, notifications, fullscreen and pointer or keyboard lock; everything else
  is refused.
- Production: a packaged build (`sparrowProduction` in its `package.json`) or `SPARROW_ELECTRON_PRODUCTION=1` turns
  devtools off, like the Wails `production` tag.
- The sidecar serves on `127.0.0.1` only and refuses any other address.

## Tests

- `cd sidecar && go test ./...`: the dispatcher, the bindings list, the CSP hashes, and the sidecar's protocol (ready
  line, a call, an error, the page and `host.js`, exit on EOF).
- `npm run test:unit` (`test/unit.test.mjs`): `sparrow://` registration per platform and package type, and which
  builds auto-update.
- `npm run test:smoke` (`test/smoke.test.mjs`, Playwright's `_electron`): starts the app in a temporary data
  directory under `xvfb-run` when it is installed, otherwise with `--ozone-platform=headless`. It checks that the page
  has no Node globals, `HubConfig` and an error round trip, the hub UI rendering without CSP violations, the workspace
  connected over native WebTransport, the hub published for local programs, a direct WebTransport session to the embedded hub, and a second launch handing
  over a `sparrow://` link. It reports WebGPU without failing on it: headless gets no adapter.
  `SPARROW_SMOKE_DISPLAY=1` uses the current display with a hidden window (a real GPU adapter);
  `SPARROW_SMOKE_APP=dist/linux-unpacked/sparrow-desktop-electron` runs a packaged build and also checks that
  devtools stay closed.
- `node test/visible-shot.mjs out.png`: opens the window on the display, saves a screenshot and prints Chromium's
  GPU feature status.
