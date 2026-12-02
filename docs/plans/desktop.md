# Desktop: Electron with TypeScript Main Process and Slim Go Hub Sidecar

Crow's desktop app (`desktop-electron/`) is Electron-only. App logic lives in TypeScript in the Electron main process (`src/`), while a minimal Go sidecar (`sidecar/`) runs only the embedded local Sparrow hub daemon.

Why: Chromium gives us reliable input/editing, native WebTransport, and WebGPU across Linux, macOS, and Windows without WebKitGTK workarounds (`WTBridge`) or dual-shell maintenance (`desktop/` Wails). Moving config, OIDC, publisher trust, connect URIs, and static web serving into TypeScript lets frontend and desktop engineers iterate in one language without touching Go unless the local Sparrow hub itself changes.

## Shape

- **TypeScript main process (`desktop-electron/src/`)**: owns config, saved profiles, OIDC PKCE + loopback callback + token refresh (`oidc.ts`), publisher trust (`trust.ts`), `sparrow://` connect URIs (`connect-uri.ts`), recovery mode, `DesktopApp` host bindings (`app.ts`), static web serving + CSP + `/host.js` (`web.ts`), protocol registration (`protocol.ts`), auto-updates (`updates.ts`), and window/IPC lifecycle (`main.ts`, `preload.ts`).
- **Slim Go hub sidecar (`desktop-electron/sidecar/`)**: wraps `internal/localhub` and `internal/forward` to run the embedded local Sparrow hub (`127.0.0.1` WebTransport + WebSocket + federated module proxy/cache), user links, local program discovery (`local-hub.json`), and the built-in `desktop` node (`Desktop.info`, `Desktop.forward`). Speaks a minimal NDJSON protocol over stdin/stdout with `src/sidecar.ts`.
- **Web client (`packages/web`)**: served directly from `../packages/web/dist` (or `resources/web/` in packaged builds, or `CROW_ELECTRON_WEB_DIR` in `npm run dev`) without a Go `embed` step. Talks to `window.sparrowHost` provided by `/host.js`.

## Defaults and Packaging

1. **Defaults:**
   - native Wayland, with WebGPU via `ForceEnableWebGpuInterop` and no Vulkan compositing on Wayland
   - Vulkan on X11
   - `disableGpuSandbox` as a setting, off by default
2. **The local hub path:** publishes `client.LocalHubPath` (`"app": "electron"`) so local programs (`sparrow node run`) find the desktop hub.
3. **Links:** when installed, registers `sparrow://` (`src/protocol.ts`).
4. **Packaging:**
   - Linux: AppImage, deb, and rpm
   - macOS: dmg (unsigned until release secrets exist)
   - Windows: NSIS installer (unsigned until release secrets exist)
   - auto-update through `electron-updater` from GitHub releases (`src/updates.ts`)
5. **CI:** builds all three platforms, runs `typecheck`, `test:go`, `test:unit`, and the Electron smoke test (both unpacked and packaged) on Linux.
