# Crow

Crow is the app and the app framework on top of [Sparrow](https://github.com/aiviarium/sparrow). Sparrow is the
protocol, the hub and the client library. Crow owns everything people see and install: the UI kit, the shells,
the web page, the desktop apps and their releases. Integrations draw the UI for the systems a hub offers, such as
[Rookery](https://github.com/aiviarium/rookery) and [Parrot](https://github.com/aiviarium/parrot), which ship no UI
of their own.

Dependencies point one way: Rookery, Parrot and Crow use Sparrow, and Crow's integrations use Rookery's API types
and Parrot's API package. Neither Sparrow, Rookery nor Parrot knows about Crow.

## Layout

```
packages/kit/          @crow/kit: the UI kit (parts, nav model, tokens, icons), React 19 on Base UI
packages/shell/        @crow/shell: the stock shell (the workbench, and immersive for phones), sign-in, settings, the playground
packages/ui/           @crow/ui: Crow's own parts (chat, composer, dictation, diffs, board, widgets)
packages/web/          The page: runs Sparrow's hull, the shell and the integrations; built into dist/
packages/console/      @crow/console: what the hub integrations share (typed calls on Rookery's and Magpie's facets, the
                       views' context, loading, formatting, layout classes), as source they bundle
integrations/rookery/  @crow/rookery: the Rookery console (hosts, machines, services, mesh, plugins, jobs, the server),
                       mounted for every rookery.console facet
integrations/magpie/   @crow/magpie: Magpie's views (people, projects, documents, issues, messages, notifications,
                       sources, settings), mounted for every magpie.settings facet, with or without Rookery
integrations/parrot/   @crow/parrot: coding agents, their sessions and chats, mounted while any facet implements
                       parrot.agents (one per machine)
desktop-electron/      The desktop app: Electron with a TypeScript main process and a slim Go hub sidecar
docs/                  ui.md: the host API modules draw with (names, types, props); the behaviour is Crow's spec
                       in aiviarium/specs (crow/spec)
deps/                  Submodules: Sparrow (its JS packages are workspace members, built by bun install), Rookery and Magpie
                       (@rookery/api, @aiviarium/magpie-api, and the dev hubs the integrations' browser tests run against) and Parrot
                       (@aiviarium/parrot-api, and the service the agents' browser tests run on its fake agent)
```

An integration is optional: `packages/web/package.json` lists them under `crow.integrations`, and one that is
not installed is not mounted.

## Releases

A tag `vX.Y.Z` publishes the desktop apps and the web page by itself as `crow-web-X.Y.Z.tar.gz`, with the file's
checksum beside it as `crow-web-X.Y.Z.tar.gz.sha256` and in `SHA256SUMS`. The archive holds the page's files at its
root, so a Rookery hub can name it as its web source: the URL of the archive and its checksum. A tag `vX.Y.Z-rc.N`
publishes a pre-release. The release also carries `release.json`, the manifest in the format of Sparrow's compat: the
host API the page provides and the interface ranges the integrations require. Every build serves the same manifest as
`version.json`, with the version the release stamps in, or `0.0.0-dev+<commit>` for a build that is no release. Run
the release workflow by hand for a rehearsal that builds everything and publishes nothing.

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

To build against another Sparrow, Rookery, Magpie or Parrot commit, check it out in `deps/sparrow`, `deps/rookery`,
`deps/magpie` or `deps/parrot`, run `bun install`, and commit the submodule. `ROOKERY_DIR` and `MAGPIE_DIR` point the
integrations' browser tests at another checkout; Magpie's need `MAGPIE_TEST_POSTGRES` (`make pg-up` in Magpie).

Agent skills are in `.claude/skills`: `crow-kit` (the kit and shells), `crow-ui` (Crow's parts), `rookery-ui`
(the Rookery and Magpie integrations and what they share) and `parrot-ui` (the agents).
