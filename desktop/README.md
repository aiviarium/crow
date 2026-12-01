# Sparrow Desktop (Wails v3 + Embedded Local Hub)

There are two desktop apps on the same Go core (`core/`):

- **Electron** (`../desktop-electron`) is the default and the one we test against. It has the installers (AppImage,
  deb, rpm, dmg, NSIS), auto-update, native WebTransport and WebGPU. Start there.
- **Wails** (this directory) is the slim variant: no bundled Chromium, on the system webview. It has the same core
  features; where WebKitGTK or WKWebView lacks something it falls back (WebTransport goes through the Go WTBridge) or
  goes without (no WebGPU). It defers to Electron: its hub is published for local programs only while no Electron app
  runs, and it doesn't register `sparrow://` on Linux or Windows (its macOS bundle declares the scheme).

The rest of this file describes the Wails app.

Runs the immutable `@aiviarium/sparrow-client` empty hull inside a native Wails desktop window backed by an **in-process local Sparrow hub** (`desktop/localhub`):

- **Local services:** Native Go services attach directly to the embedded hub (includes a built-in `desktop` facet with `annotations["app.locality"] = "local"`).
- **1-hop federation over WebTransport:** Configure one or more remote Sparrow hubs as peers; their facets appear as `<peer-id>/<facet>` and their signed `web.modules` are proxied, hash-verified, and cached on disk for offline reloads.
- **WebTransport everywhere (including WebKitGTK & WKWebView):**
  - **Local hub ↔ remote hubs (Go ↔ Go):** Uses HTTP/3 **WebTransport** (with SPKI pinning) on Linux, macOS, and Windows.
  - **Direct mode on Linux/macOS (`!window.WebTransport`):** Automatically uses the Go loopback **WTBridge** (`desktop/localhub/wtbridge.go`), relaying loopback WebSocket from the WebView to real HTTP/3 **WebTransport** against the remote hub (`WT-Bridge`).
  - **WebView2 (Windows/Chromium):** Connects natively over **WebTransport** (`WT`).
- **OIDC PKCE (RFC 8252, S256):** Discovers hub auth via `GET /sparrow/auth` and supports both **System Browser** (`"system"`, default) and **In-App** (`"local"`) OIDC login flows, with ephemeral or fixed loopback `oidcCallbackPort` and `0600` token persistence.
- **Connection Strings (`sparrow://`):** Accepts `sparrow://connect?...` via CLI positional argument, the OS link handler, or the sign-in flow. The app runs once: a link opened while it runs goes to the open window.
- **Built-in hub UI:** When no signed shell module mounts into `#sparrow-root`, a fallback workspace shows the hub (overview, nodes and peers, secrets). Connecting to another hub goes through a full-window sign-in flow, with the technical connect dialog under "Advanced setup". Signing out keeps a hub in the list without its token; forgetting it removes it, unlinks a peer, and goes back to the local hub if it was in use. Both delete `oidc-tokens.json`. It is replaced as soon as a shell mounts. Shells can reuse it, see [Hub UI for shell modules](#hub-ui-for-shell-modules).

## Build & Run

```sh
# 1. Build Crow's web client into webdist/dist, which the binary embeds (it is not committed)
(cd .. && bun install && bun run desktop-web)

# 2. Run Go unit tests (connect URIs, OIDC PKCE, localhub, WTBridge)
go test -v ./...

# 3. Build the desktop binary. On Linux it needs no cgo: it loads GTK 4 and WebKitGTK 6.0 at run time.
CGO_ENABLED=0 go build -tags purego,production -o sparrow-desktop .
# Windows: go build -tags production -ldflags -H=windowsgui
# macOS (cgo): go build -tags production, then bundle with darwin/Info.plist (see .github/workflows/release.yml)
# Without the production tag the window has the web inspector.
```

The Go side the window calls lives in `core/` (`core.App`, with no Wails import); `main.go` is the Wails adapter
that binds it as `main.App`. `../desktop-electron` runs the same `core.App` behind an Electron window.

## Connecting to a Hub

1. **Quick Connect (`sparrow://` URI):** Pass as a positional CLI argument, or paste into **Connect a hub** (Ctrl+Shift+K). A link given at startup opens the sign-in flow once the local hub is up. When a saved remote hub answers 401 or 403 at startup, the flow opens and asks to sign in again:
   ```sh
   ./sparrow-desktop "sparrow://connect?url=https://hub.example.com&name=Prod&auth=oidc&rk=<64-char-hex>"
   ```
2. **Direct mode via CLI flags:**
   ```sh
   ./sparrow-desktop -hub https://hub.example.com -token <token> -root-key <64-char-hex>
   ```
3. **Federated local-hub mode:** Add one or more peer hubs in the UI (or in `config.json` below) to federate remote facets (`<peer-id>/<facet>`) alongside local Go services.

## Optional Config (`SPARROW_DESKTOP_CONFIG` or `~/.config/sparrow-desktop/config.json`)

```json
{
  "dataDir": "/path/to/data",
  "modulesDir": "/path/to/local-modules",
  "oidcBrowser": "system",
  "oidcCallbackPort": 0,
  "rootKeys": ["<64-char-hex-ed25519-pubkey>"],
  "peers": [
    {
      "id": "remote",
      "url": "https://hub.example.com:4433/sparrow/wt",
      "pin": "<64-char-hex-spki-sha256>",
      "credential": "<peer-link-credential>",
      "webBaseUrl": "https://hub.example.com"
    }
  ]
}
```

`rootKeys` here are trusted for every hub. Keys accepted while linking a hub are kept on that hub's saved entry and
trusted for its modules only (see below).

## Module publishers

A hub can name who signs its web modules in `GET /sparrow/auth` (`"modules": {"publisher", "keys"}`; the sparrow hub
sends its `web.rootKeys` and `web.publisher`). Linking the hub, by address, peer or connect link, shows the publisher
and the key's fingerprint in one step of the sign-in flow, accepted by default; a connect link's `rk` fills it in when
the hub names nobody, and an `rk` the hub does not advertise is refused. An accepted key covers that hub's modules
only: every facet when the window talks to the hub directly, `<link id>/` facets when it is linked through this
computer. At startup the app asks each trusted hub again; when the keys changed, the old ones are dropped and the
new ones wait for the person. Modules refused for `unknown_key` show a notice ("N modules from <hub> are blocked")
with a Trust action, which takes the advertised key or asks for one to paste and checks it against the modules'
key ID.

## Through this computer

A hub can be reached directly (the window talks to it) or through the embedded hub, which then offers its facets as
`<id>/<facet>` next to the local ones and caches its web modules.

- With an invite that carries a link credential (`sparrow://peer`, or `sparrow://connect` with `peer`, `id`, `cred`),
  the embedded hub links to it as a peer, the way hubs federate.
- Without one, the embedded hub connects as the signed-in user (`localhub.UserLink`): towards the remote hub it is an
  ordinary web client with the user's token, so the remote hub applies the user's own permissions; towards the embedded
  hub it is a peer on a loopback `wss://` endpoint with a pinned self-signed certificate. Calls are relayed unchanged.
  It works one way: the remote hub cannot call into this computer.

A user link keeps its sign-in going: it refreshes the session ticket before the session expires and renews an expired
or refused token with the OIDC refresh token. When that is not possible it reports `signed-out` (the
`sparrow:userlink` event) and the window asks to sign in again. Refresh tokens stay in the config file and are never
sent to the window. Saved user links start again with the app.

## Local forwards

The built-in `desktop` facet has `Desktop.forward`, which lets a module reach a TCP service through the hub with a
native program: it listens on this computer's loopback (`listen`, `127.0.0.1:0` by default) and joins each connection
to a byte-stream method of a facet the embedded hub offers. That method takes a struct with one byte-stream field,
which carries what the program sends, and answers a byte stream; `args` gives its other fields by name, as text. Once
it listens it opens `openUrl`, or writes `openFile` to a private file named `openFileName` and opens that, with the
system's handler; `{address}`, `{host}` and `{port}` are replaced in both. Its output is a stream of events
(`listening` with the address, then `opened`, `closed` and `failed` per connection), and cancelling the call stops the
forward.

Each connection's call carries the context of the `Desktop.forward` call, so the hub checks the window's principal as
well as `node:desktop`'s (`AllowCalls` grants that node use): the forward reaches no more than the window does. It
needs the facet on the embedded hub, so it works for a hub reached through this computer, not directly.

```js
const call = session.open("desktop", "Desktop.forward", {
  facet: "work/host.abc", method: "Network.connect", args: { port: "3389" },
  openFile: "full address:s:{address}\r\nusername:s:agent\r\n", openFileName: "abc.rdp",
})
```

## Startup and recovery

The app starts on the sign-in screen unless a saved remote hub connects. Closing it (or "Skip for now") stays on the
embedded hub.

A build lists how it may reach remote hubs in `shippedRoutes` (default `direct,local`). A distribution that should only
connect directly builds with `-ldflags "-X main.shippedRoutes=direct"`, and the sign-in flow then never offers "Through
this computer".

**Ctrl+Alt+Shift+R** reloads into recovery mode from any state: the embedded hub with the stock built-in UI, no trusted
root keys, no module snapshot, and no shell modules. Saved hubs are not changed. The banner offers "Restart normally" and
"Restart on this computer" (which also stops using the saved remote hub). The shortcut is registered by a plain script
before anything else loads; if a shell hangs the page so that no key reaches it, start with `-recovery`.

## Hub UI for shell modules

The built-in UI is `@crow/shell` (`packages/shell`) on `@crow/kit` (`packages/kit`); `bun run desktop-web` at the
repository root builds it into `webdist/dist`. The desktop passes it to shell modules as
`host.shared.desktop.ui`, bound to the desktop's own context, which includes saved hubs, federated peers and switching
through the Go side. The build also merges `packages/kit/dist/runtime/importmap.json` into the page's import map, so
modules can import `solid-js`, `@solidjs/web` and `@ui-sdk/*` and use the UI kit (`docs/ui.md`); the page offers
hostApi 3.3.0.

```js
export default function register(host) {
  const ui = host.shared.desktop.ui;
  ui.ensureStyles();
  ui.renderNodes(document.querySelector('#my-nodes')); // context defaults to ui.context
  document.querySelector('#switch').onclick = () => ui.openSignIn();
}
```
