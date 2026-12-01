# Crow

Crow is the app and the app framework on top of [Sparrow](https://github.com/aiviarium/sparrow). Sparrow is the
protocol, the hub and the client library. Crow owns everything people see and install: the UI kit, the shells,
the web page, the desktop apps and their releases. Integrations draw the UI for the systems a hub offers, such as
[Rookery](https://github.com/aiviarium/rookery), which ships no UI of its own.

Dependencies point one way: Rookery and Crow use Sparrow, and Crow's Rookery integration uses Rookery's API
types. Neither Sparrow nor Rookery knows about Crow.

## Layout

```
packages/kit/          @crow/kit: the UI kit (parts, nav model, tokens, icons), Solid 2 on ui-sdk
packages/shell/        @crow/shell: the stock shells (console and immersive), sign-in, settings, the playground
packages/ui/           @crow/ui: Crow's own parts (chat, composer, dictation, diffs, board, widgets)
packages/web/          The page: runs Sparrow's hull, the shell and the integrations; built into dist/
integrations/rookery/  @crow/rookery: the Rookery console, mounted for every rookery.console facet
desktop-electron/      The desktop app (primary): Electron, with the Go side as a sidecar
desktop/               The slim desktop app on Wails and the system webview
docs/                  ui.md (the UI contract for modules) and plans/
deps/                  Submodules: Sparrow (its JS packages are workspace members, built by bun install) and Rookery
                       (@rookery/api, and the dev hub the integration's browser tests run against)
```

An integration is optional: `packages/web/package.json` lists them under `crow.integrations`, and one that is
not installed is not mounted.

## Working on it

```sh
git submodule update --init
bun install
bun run build        # kit, shell, integrations, then the page
bun run test
bun run typecheck
bun run lint
bun run playground   # Crow's parts on port 7947; the kit's own is in packages/shell (7944)
```

To build against another Sparrow or Rookery commit, check it out in `deps/sparrow` or `deps/rookery`, run
`bun install`, and commit the submodule. `ROOKERY_DIR` points the integration's browser tests at another Rookery
checkout.

Agent skills are in `.claude/skills`: `crow-kit` (the kit and shells), `crow-ui` (Crow's parts) and `rookery-ui`
(the Rookery console).
