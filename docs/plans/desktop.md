# Desktop: Electron first, Wails slim

Electron is the primary desktop app and what we test against. The Wails app stays as a slim variant: smaller and lighter, on the system webview, with the same features where its webview allows.

Why: in daily use the Electron build holds up far better on Linux than WebKitGTK. Editing and input behave, remote desktop is smoother, native WebTransport replaces the Go bridge, and WebGPU works. It also matches the browser path that remote users take. Electrobun was considered: on Linux it either uses WebKitGTK again or bundles Chromium as Electron does, from a younger project.

## Shape

- `desktop/core` holds all the app logic: the local hub, peers, sign-in, profiles, settings, trust and connect links. It has no Wails or Electron import.
- **Electron** (`desktop-electron/`) runs core as a sidecar and talks to it over IPC through the preload. **Wails** (`desktop/`) binds core directly.
- The web client doesn't know which shell it's in (`window.sparrowHost`).
- A feature goes into core first, and is only shell code when it truly is shell code.

## Electron as primary

1. **Defaults:**
   - native Wayland, with WebGPU via `ForceEnableWebGpuInterop` and no Vulkan compositing on Wayland
   - Vulkan on X11
   - `disableGpuSandbox` as a setting, off by default
2. **The local hub path:** Electron publishes `client.LocalHubPath` as the primary app. Wails publishes it only when no Electron instance does, so local programs find one hub.
3. **Links:** when installed, Electron registers `sparrow://`; Wails registers it only if Electron isn't installed.
4. **Packaging:**
   - Linux: AppImage, deb and rpm
   - macOS: dmg, signed and notarized
   - Windows: NSIS installer, signed
   - auto-update through electron-updater from GitHub releases
   Signing needs the release secrets in CI; until then, builds are unsigned.
5. **CI:** build all three, run the Go tests and the Electron smoke test on Linux, and run Wails' build and Go tests so the slim variant keeps working.
6. **Docs:** desktop/README.md describes both, and says Electron is the default.

## Wails as slim

- **Same core features.** Where WebKitGTK lacks something (WebTransport, WebGPU), it uses the fallback (WTBridge) or hides the feature, and says so in its README.
- **Smaller build:** no bundled Chromium.
- **Tested for:** its build, the Go tests, and a smoke start in CI. It's not part of the daily review loop.

## Also in core, for both

- Trust on link: a hub advertises its module signing keys, and linking asks once. Blocked modules show a notice with a Trust action.
