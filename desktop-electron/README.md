# Crow Desktop (Electron)

Crow's desktop app. It shows the web client in Chromium, runs all app/desktop logic (config, saved hubs, OIDC sign-in, publisher trust, recovery, static web serving, `sparrow://` links) in TypeScript in the Electron main process (`src/`), and uses a minimal Go sidecar (`sidecar/`) solely for the embedded local Sparrow hub daemon (`localhub`, `userlink`, and the built-in `desktop` node).

- Electron **45.5.0** (Chromium **156.0.8078.109**, Node 24), pinned in `package.json`.
- TypeScript main/preload sources live in `src/` and compile to `build/app/`.
- The slim Go sidecar lives in `sidecar/` (with `internal/localhub` and `internal/forward`).

## Run it

Needs Go and Node/Bun. From the repository root:

```sh
bun install && bun run build        # builds packages/*, integrations/*, and packages/web/dist
cd desktop-electron && npm ci && npm start
```

`npm start` compiles `src/` into `build/app/`, builds the Go sidecar into `build/`, and launches Electron serving `../packages/web/dist`. `npm ci` downloads the Electron binary: Electron's install script is approved in `package.json` under `allowScripts`, and `scripts/ensure-electron.mjs` (on postinstall and before `start` and `dev`) downloads it when npm skipped that script, as it does when a user-level `allow-scripts` setting replaces the approval. To see a client change live, use `npm run dev`.

Options: `--recovery`, `--no-publish`, `--hub=<url>`, `--token=<token>`, `--root-key=<hex>` and a `sparrow://` link, passed after `npm start --`. `CROW_ELECTRON_USER_DATA` moves the data directory.

### Working on the web client

```sh
npm run dev
```

`npm run dev` compiles `src/` and builds the sidecar once, runs `packages/kit` and `packages/shell` in `tsc --watch`, builds the integrations once if they have no build, assembles the page into `build/web` with `packages/web/build.mjs --out`, and starts Electron serving that directory (`CROW_ELECTRON_WEB_DIR`) with live CSP hash calculation. A saved web client change reloads the window in about a second. Main-process (`src/`) or Go sidecar (`sidecar/`) changes require restarting `npm run dev`.

### Other scripts

- `npm run typecheck`: checks `src/*.ts` with `tsc --noEmit`.
- `npm run build:main`: compiles `src/` into `build/app/`.
- `npm run build:sidecar`: builds the Go sidecar into `build/`.
- `npm run start:prod`: as `start`, with devtools off.
- `npm test`: `typecheck`, `test:go`, `test:unit`, then `test:smoke`.
- `npm run pack`: a directory build in `dist/linux-unpacked/` (run `dist/linux-unpacked/crow-desktop-electron`).
- `npm run dist:linux`, `dist:mac`, `dist:win`: the installers, below.

## Packaging and updates

electron-builder makes, in `dist/`, named `crow-desktop-<version>-<os>-<arch>.<ext>`:

- Linux: AppImage, deb and rpm, x64 and arm64 (`npm run dist:linux`; rpm needs `rpmbuild`)
- macOS: dmg, x64 and arm64 (`npm run dist:mac`, on a Mac)
- Windows: an NSIS installer, x64 (`npm run dist:win`)

`scripts/build-sidecar.mjs` cross-builds the sidecar into `build/<os>-<arch>/` for each target (Go, no cgo), and `extraResources` packages both the sidecar and `../packages/web/dist` (under `resources/web/`). CI builds all three on every push; a `v*` tag puts them, with the `latest*.yml` files, on the GitHub release (`.github/workflows/release.yml`).

**Unsigned for now.** Signing and notarization need release secrets that don't exist yet; the TODOs in `release.yml`, `package.json` (`mac.identity`) and `src/updates.ts` say what to add. Until then Windows shows SmartScreen's warning and macOS needs right-click, Open.

**Auto-update** (`src/updates.ts`, electron-updater): Windows and AppImage builds check the GitHub releases at start and every six hours, download a newer version and install it when the app quits. deb and rpm are updated by the package manager; macOS waits for signing, since Squirrel.Mac installs only signed updates. `"autoUpdate": false` in `electron-settings.json` (or `CROW_ELECTRON_AUTO_UPDATE=0`) turns it off.

**`sparrow://` links** (`src/protocol.ts`): an installed build makes itself the handler once per version and location: `setAsDefaultProtocolClient` on Windows and macOS, `xdg-mime` with the package's `crow-desktop-electron.desktop` for deb and rpm, and for an AppImage a desktop entry for its path under `~/.local/share/applications`. A development run (`electron .`) never registers. `CROW_ELECTRON_REGISTER=0` skips it.

## How the bindings travel

```
page ── window.sparrowHost (/host.js served by src/web.ts)
     ── window.sparrowElectron (src/preload.ts, contextBridge)
     ── ipcRenderer.invoke('sparrow:call')  →  src/main.ts
     ── DesktopApp (src/app.ts)
          └─ Sidecar (src/sidecar.ts) ↔ NDJSON stdin/stdout ↔ Go sidecar (localhub + userlinks + desktop node)
```

- **App logic in TypeScript:** `src/app.ts` owns config (`~/.config/crow-desktop-electron/sparrow/config.json`), saved profiles, OIDC PKCE + loopback callback + token refresh (`src/oidc.ts`), publisher trust, `sparrow://` URI parsing, and recovery mode.
- **Slim Go sidecar:** `sidecar/main.go` speaks a minimal NDJSON protocol (`init`, `addUserLink`, `removeUserLink`, `reauthorizeUserLink`, `removePeer`, `tokenRequest`/`tokenResponse`, `userLinkState`, `shutdown`). A `tokenResponse` error carries `signedOut` when the sign-in is over (no token, or the provider refused the refresh token for good); any other failure leaves a user link signed in, offline, and retried with backoff. It embeds only the local Sparrow hub (`127.0.0.1` WebTransport + WebSocket + module proxy/cache), user links (each a login mount of the remote hub, signed in with the user's token, which the sidecar asks the main process for), and the built-in `desktop` node (`Desktop.info` and `Desktop.forward`). `Desktop.forward` opens only `http`, `https` and `mailto` URLs, and only files of document, media and remote desktop types (`internal/forward/open.go`); a program or script it is asked to open is refused.
- **Errors and events:** errors thrown by `DesktopApp` reach the page as `new Error(<message>)` unchanged (the UI checks exact error messages such as `sign-in cancelled`). Events (`sparrow:link`, `sparrow:userlink`, `sparrow:trust`) go from `DesktopApp` to `win.webContents.send('sparrow:event')` and `sparrowHost.on`.

### Lifecycle

`src/main.ts` starts the local static HTTP server (`src/web.ts`), spawns the Go sidecar and sends `init`, starts saved user links and background publisher checks, and opens the window at the web server's URL. On quit it shuts down in-flight OIDC flows, closes the web server, and stops the sidecar (closing stdin, escalating after 5 s). The page's port is kept in `electron-state.json` and reused when free so origin storage persists across launches.

## Platform details

- **WebTransport: native.** Chromium has WebTransport, so the page connects with it directly, to the embedded hub (with the pinned certificate hash) and to remote hubs. The immersive home shows `WT` after the connection (Settings > About too).
- **WebGPU.** `navigator.gpu` is there, and with the setting `"webgpu": true` (the default) the app forces it on for GPUs Chromium has not allowed yet, with `--enable-unsafe-webgpu` and one more feature:
  - on native Wayland (the default on a Wayland session): `ForceEnableWebGpuInterop`, as Vivaldi does with NVIDIA on Wayland.
  - on X11 (`npm start -- --ozone-platform=x11`, or an X11 session): Chromium's `Vulkan` feature.

  `"disableGpuSandbox": true` adds `--disable-gpu-sandbox` (off by default). Both settings are in `~/.config/crow-desktop-electron/electron-settings.json`; `CROW_ELECTRON_WEBGPU` and `CROW_ELECTRON_DISABLE_GPU_SANDBOX` (`0` or `1`) override them. `node test/gpu-check.mjs [--ozone-platform=x11]` prints the platform, switches, GPU status, and adapter.
- **Context menu.** `src/main.ts` adds spelling suggestions, cut, copy, paste, select all, links, and Inspect in development builds.
- **In-window sign-in** (`oidcBrowser: "local"`) opens the identity provider in a separate window without the preload and in its own session (`persist:signin`), closing when sign-in returns to the app. Closing it by hand cancels the sign-in and stops its callback server. Only the sign-in the app started opens there; any other link leaves for the system browser. A sign-in that fails stays on the callback page, which shows the error and a "Back to Crow" link, instead of reloading the app.
- **Ctrl+Alt+Shift+R** is caught in `before-input-event` on both windows and calls `EscapeHotkey`.
- **sparrow:// links.** A second launch with a link hands it to the running window (`second-instance`), emitting `sparrow:link`. `PendingConnectURI` hands a link over once, so a reload does not run it again.
- **Tokens at rest.** `config.json` holds the saved hubs' tokens, refresh tokens and peer credentials sealed with Electron `safeStorage` (the OS keychain), as `safe:v1:` values. A config from before this is sealed at the next start, and `oidc-tokens.json` of older versions is deleted. A value the keychain can no longer open is dropped, which signs that hub out. Where there is no keychain (a Linux without a Secret Service or kwallet, where `safeStorage` falls back to a fixed key), the file stays plaintext, readable by its owner only (mode 0600).
- **Renewing a token.** `AccessToken(baseURL, force)` renews a direct hub's token before it expires. The page passes `force` after the hub answered 401 or 403, which renews it whatever its expiry says. A sign-in kept through an address redirect is saved under the address the hub redirected to.

**Spelling** (`src/spelling.ts`): Chromium checks words in the window. The page's text menu draws the corrections (the browser's own menu never opens over it), asking the preload's `spelling.misspelled` and `spelling.suggest` (`webFrame`). `spelling:state`, `spelling:set` and `spelling:add` (IPC, from the app's own frame only) read and change whether checking is on and its languages, which are kept in `electron-settings.json` as `"spelling": {"enabled": true, "languages": null}`. No languages means the system's. The page also keeps the choice on the hub (`client.crow.spelling`) and sends it here when it differs. Only the languages the session lists as available are taken, five at most; macOS checks through the system and offers no choice.

## Security

- The window: `contextIsolation`, `sandbox`, no `nodeIntegration`, `webSecurity`; the preload exposes only `sparrowElectron` (binding names, `call`, `on`, and the spelling helpers). No `<webview>`, no new windows (links go to the system browser), and navigation away from the app origin is refused.
- CSP on every page `src/web.ts` serves: `default-src 'none'`; scripts from the origin, the hashes of the page's inline scripts, `blob:` (the hull imports hash-verified web modules from `blob:` URLs) and `'wasm-unsafe-eval'`; connections to loopback and to `https:`/`wss:` hubs; `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`.
- Permissions: the app origin gets clipboard, notifications, fullscreen and pointer or keyboard lock; everything else is refused.
- Production: a packaged build (`crowProduction` in its `package.json`) or `CROW_ELECTRON_PRODUCTION=1` turns devtools off.
- `src/web.ts` serves on `127.0.0.1` only.

## Tests

- `npm run typecheck`: TypeScript type-check of `src/`.
- `npm run test:go`: Go vet/tests for `sidecar/`, `internal/localhub`, and `internal/forward`.
- `npm run test:unit`: `test/unit.test.mjs` (protocol, updates), `test/app.test.mjs` (`DesktopApp`, connect URIs, trust, recovery, user links), `test/web.test.mjs` (CSP, static serving), `test/oidc.test.mjs` (PKCE, refresh, the callback page).
- `npm run test:smoke` (`test/smoke.test.mjs`, Playwright's `_electron`): starts the app in a temporary data directory under `xvfb-run` or `--ozone-platform=headless`. Checks no Node globals, `HubConfig` and error round trip, hub UI rendering without CSP violations, workspace connected over native WebTransport (`WT`), hub published for local programs, direct WebTransport session, and second-instance `sparrow://` link handoff. `CROW_SMOKE_APP=dist/linux-unpacked/crow-desktop-electron` runs a packaged build and checks devtools stay closed.
- `node test/visible-shot.mjs out.png`: opens the window on the display, saves a screenshot and prints Chromium's GPU feature status.
