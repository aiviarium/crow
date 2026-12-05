---
name: rookery-ui
description: "Use when building or changing Crow's hub integrations: Rookery's (integrations/rookery), Magpie's (integrations/magpie) and what they share (packages/console): navigation nodes, pages and flows on the kit, and the mid-level parts they hold, such as the rich-text editor. Covers uiFor and Ctx, where each part lives, lazy modules, and how the console is tested in happy-dom and in real browsers."
---

# Rookery's UI

Crow draws a hub's Rookery and Magpie with two integrations that share one foundation. `@crow/rookery` (`integrations/rookery`) is the Rookery console: hosts, machines, services, mesh, plugins, jobs and audit, the server. `@crow/magpie` (`integrations/magpie`) holds Magpie's views: people, groups and grants, projects, documents, issues, messages, notifications, sources and the settings pages; it mounts for every `magpie.settings` facet, with or without Rookery, under the namespace `magpie`, and provides the hub's name, the person and the shell's preferences. `@crow/console` (`packages/console`, source the integrations bundle) has what both use: the typed `Api` on both systems' facets (`src/api.ts`), `rpc.ts`, `load.ts`, `format.ts`, `value.ts`, the `Ctx` and frame in `common.tsx`, the `kinds` of things each opens (Rookery's under `rookery.console`, Magpie's under `magpie`, so one opens the other's), the layout classes (`style.ts`), the lazy code module and the test harness (`test/fake.ts`, `test/render.ts`, `test/devhost.ts`). Paths below without a package are in whichever integration holds the area.

The Rookery console is Crow's Rookery integration, `@crow/rookery` in `integrations/rookery`. Rookery itself has no UI: the page mounts the integration with `hull.mountLocal` for every `rookery.console` facet the hub offers (`packages/web/page/integrations.js`). It draws everything with the kit and adds the platform's pages and collections to the navigation tree: hosts, machines, mesh, services, projects, people, plugins and settings. It also holds the mid-level parts that sit between the kit and Crow's feature packages.

Three levels:

| Level | Where | What |
| --- | --- | --- |
| Core | `packages/kit` (`@crow/kit`) | The kit: buttons, fields, forms, tables, dialogs, the part registry, the nav model |
| Mid | `integrations/rookery/src` | The platform's pages and collections, and parts others build on: the rich-text editor, and later people and space pickers, activity and comments, a plugin's settings UI |
| High | `packages/ui` (`@crow/ui`) | Feature packages: chat and agents, diffs, boards |

No explanatory prose in views: labels, titles and errors only. Express a constraint in the UI (don't offer what isn't allowed), not in a sentence.

Use the kit first. Before you write a widget, look for it in the kit (`@crow/kit`). A generic widget the console is missing belongs in the kit, not here. The `crow-kit` skill covers the kit itself, including the React rules and Base UI underneath it. The types of every Rookery interface come from `@rookery/api`, `deps/rookery/api` in the Rookery submodule; the platform's (people, spaces, documents, issues, messages, notifications, settings, sources and the platform's access, jobs and audit) come from `@aiviarium/magpie-api`, `deps/magpie/packages/api`.

## How the module starts

- `src/index.tsx` is the entry: `register(host)` gets the client's `ModuleHost`.
- `uiFor(host)` gives the module its `Ui` handle: `ui.node`, `ui.panel`, `ui.command`, `ui.part`, `ui.override`, `ui.toast`, `ui.confirm`, `ui.prompt`, `ui.nav`. Every id and part name it registers is under the facet's name, `rookery.console.*`. `sparrow.*` parts are the kit's: override them, never define them.
- `registerConsole` in `src/app.tsx` registers the nodes (docs/ui.md 5.2): Hosts and Services as collections in the hub's `nodes` screen, Machines and Projects as collections in apps, Team and Activity as sections of pages, its overview, General settings, plugins, plugin sources and the server (version, upgrades, web build) as pages of the hub's `settings` screen under its Hub heading (`group: HUB`, with `keywords`), and a page `for` each kind of thing (a host's ten pages in Use, Run and Set up; a module mounted with the console may add more, see Pages other modules add). A list is a collection's `items`, `columns`, `filters` and `actions`, never a table a page draws; its `layer` loads or polls while the collection is shown and holds the dialogs its actions open, and `loading` and `error` come from the store. `test/render.ts`'s `collected` draws a collection spec in a test. Things open with `nav.open(ref, { from })`, `from` being the collection or page they are opened from (a folder from the host's Files page). Each screen gets a `Ctx` (`src/views/common.tsx`):

| Field | What it is |
| --- | --- |
| `api` | The typed RPC client for Rookery's facets (`src/api.ts`); `api.has(facet)` says whether the hub offers it |
| `ui` | The `Ui` handle |
| `ns` | The facet's name, the namespace of every id |
| `caps` | The client's capability bus, when there is one |
| `editor` | Loads the rich-text editor's lazy module; absent where it can't load |

- `common.tsx` has the shared frame: `Page`, `Section`, `Missing`, `useAction`, `usePeople`, and re-exports the kit's `Loading`. `load()` and `useLoad()` in `src/load.ts` are the kit's loader with Rookery's error words. A read of something that may not exist (a plugin that declares no settings) goes through `orNone` in `src/rpc.ts`, so it is an empty state, not an error.

## Where the parts live

| Part | Files |
| --- | --- |
| A collection or page and the pages of its things | `src/views/<area>.tsx` |
| What a link's tab is called before its page is known (`ui.refLabel` for each kind: a noun, and a name where the module has the thing or reads it once) | `src/views/names.ts` |
| Widgets for dashboards (hosts, machines, jobs) and for a project's overview (people, projects inside) | `src/views/widgets.tsx`, registered with `ui.widget`; the project's area and boards in `src/views/project-dashboard.tsx` |
| The rich-text editor | `src/editor/` (in `integrations/magpie`, lazy module `magpie.editor`) |
| The editor in a view | `src/views/richtext.tsx` (`RichText`) |
| The code editor | `src/code/` (`@crow/console/code-module`, lazy module `<integration>.code`) |
| The code editor in a view | `src/views/code.tsx` (`CodeEditor`) |

## The rich-text editor

A text field first: typing, selection, undo, paste, composition and the caret behave as a good text field's do, on desktop and phone. Each feature on top is a ProseMirror plugin a field can leave out.

| File | What it is |
| --- | --- |
| `field.ts` | `createField(mount, options)`: the core, with history and the base keymap |
| `schema.ts` | The schema for the features turned on; a plain field has paragraphs only |
| `plain.ts` | Plain text in and out: a line is a paragraph |
| `formatting.ts` | Formatting keys (`formatting`) |
| `shortcuts.ts` | Markdown shortcuts as you type (`shortcuts`) |
| `markdown.ts` | Markdown in and out, and Markdown paste (`markdown`); a mention is `[Name](user://<hex>)` |
| `suggest.ts` | The picker a trigger character opens: keys, taps, and a bottom sheet on a phone |
| `mentions.ts` | `@` mentions from a `MentionSource` (`mentions`); `views/people.ts` makes one from `Users.search` |
| `blocks.ts`, `markdown-blocks.ts` | Callouts, to-dos, tables and images (`blocks`), and their Markdown as GitHub writes it |
| `slash.ts` | The `/` menu of blocks (`slash`); Image only with an `ImageSource` (`views/images.ts` uploads to `magpie.blobs` (`/blobs/<id>`), or takes an address) |
| `drag.ts` | A handle to drag blocks by mouse or finger, and Mod-Shift-Up/Down to move them (`drag`) |
| `tables.ts` | Tables in `blocks`: Tab through cells (past the last adds a row), column resizing, a line kept below a final table, deleting a whole selected table, and the row and column commands |
| `menu.ts` | The field's menu (`Field.menu(at)`): clipboard, select all, formatting, "Turn into", table commands; `RichText` draws it with the kit's `PointMenu` on a right-click or long press |
| `collab.ts`, `collab-module.ts`, `shared.ts` | Optional shared editing on a Yjs fragment, in the lazy `magpie.collab` module, which uses the editor module's ProseMirror; `CollabModule.bind` makes a field's `collab` option, `ctx.collab()` loads it |
| `provider.ts` | `DocProvider` (in the collab module, `CollabModule.provider`): y-protocols sync and presence over a `SyncConnection`, reconnecting with backoff, edits counted unsaved until the replica's step 2 confirms them, and kept in IndexedDB meanwhile |
| `docs.ts` | What pages add: `[[` links to pages (`links`, kept as mentions of `document://` URIs, opened by a click or Mod-Enter), code colours (`code`, the kit's tokenizer, only touched blocks again), the outline (`headingsOf`), and file blocks through blobs |
| `placeholder.ts`, `style.ts` | The placeholder, and the look in the kit's tokens |
| `module.ts`, `api.ts` | The lazy module's entry, and what the console knows of it without loading it |

In a view, use `RichText`:

```tsx
<RichText ctx={ctx} label="About" value={text()} onChange={setText} features={{ formatting: true, shortcuts: true, markdown: true }} />
```

It draws the kit's text area until the editor's module has loaded, and keeps it where the module can't load.

Rules for the editor:

- A new feature is a plugin of its own in `src/editor/`, off unless the field asks for it.
- Never import from `src/editor/` in the console except types and `api.ts`: that would pull ProseMirror into the eager bundle. Check the size `bun run build` prints for `console.js`.
- Code is not edited here: use the code editor below.

## The code editor

CodeMirror 6, in `@crow/ui/code` (`packages/ui/src/code/cm/`): one editor, diff and language-server client for the files page and for Crow's own `CodeEditor` and `DiffView`. Each integration's lazy module `<id>.code` (`@crow/console/code-module`) only provides it under the facet's key; an integration's bundle must not import from `@crow/ui/code` except through `@crow/console/code` (types, ids).

| File | What it is |
| --- | --- |
| `@crow/console/code` | The types from `@crow/ui/code` (`CodeModule`, `CodeEditor`, `DiffEditor`, `LspChannel`...) and the ids; all the console knows of the module |
| `packages/ui/src/code/cm/editor.ts` | `createEditor` / `openEditor`: language, read-only, wrapping, line numbers and the language server are compartments; `menu()` for the context menu |
| `.../cm/theme.ts` | The look: `var(--sp-*)` and the code colours `--sp-syn-*` on the highlight tags, so light, dark and a hub's changes follow with no script. No literal colours |
| `.../cm/keys.ts` | The keys the editor gives up to the shell |
| `.../cm/languages.ts` | Languages by file name or id from `@codemirror/language-data`, loaded when first needed |
| `.../cm/lsp.ts` | Language servers: `attachLanguageServer` runs `@codemirror/lsp-client` on an `LspChannel` (one JSON-RPC message per frame, as a WebSocket carries it), `webSocketChannel(url)` opens one |
| `.../cm/merge.ts` | `createDiffEditor`: `@codemirror/merge`, side by side or inline |
| `views/fileeditor.tsx` | `FileEditor`: a host file in `CodeEditor` with save (`Files.write` with `ifMatch`, the digest the host sent with the read, else one this page hashes; with neither, the save reads the file from the host and writes only if it is what the editor started from, and never writes unchecked), conflicts, a watch on the file (one look at a time, none in a hidden tab), and its language server |
| `views/code.tsx` | `CodeEditor` for views: a text area until the module loads (and where it can't), the kit's `ContextMenu` around the editor; `view` makes it read-only and quiet and `maxHeight` sizes it to its text. `CodeDiff`: two texts compared (side by side or inline, read-only), a code block where the editor can't load |

Rules:

- Keys (docs/ui.md 5.10): the shell listens on the window in the bubble phase and reads a prevented default as taken. `keys.ts` removes Ctrl/Cmd+Shift+P, F1 and Ctrl/Cmd+K from the editor's keymaps. Everything else the editor binds is its own.
- Context menu: the editor draws none; the kit's `ContextMenu` opens on right-click, long-press and the menu key, with items from `editor.menu()` made as it opens.
- The look comes from tokens only: never a literal colour. `bun run e2e:code` fails on anything drawn light and grey in the dark theme.
- Tooltips and panels of the editor sit in `document.body` (fixed), so a scroller around the editor never cuts them off.
- No build patches a dependency: the stack is plain ESM with no workers or wasm.
- LSP: a server attaches to every editor of its `languages` that has a path, open now or later; the models' URIs are `file://` paths on the host. `attachLanguageServer` takes `reconnect` (a dropped connection is opened again and the open documents are sent again) and `onState`. On a host, `Lsp.servers` and `Lsp.connect` (rookeryd, `rookery/hostd/lsp.go`) run the server as the agent account in a workspace and relay its stdio, LSP frames unchanged, as byte streams; the built-in servers are gopls, typescript-language-server and rust-analyzer when they are on the agent's PATH or in its `go/bin`, `.cargo/bin`, `.local/bin`, `.npm-global/bin` or `.bun/bin`. A host declares more with one JSON file each in `/etc/rookery/lsp.d/` (`name`, `languages`, `extensions`, `rootMarkers`, `command`); a plugin's feature writes the file, and only root writes there, so a caller never names a command. `src/lsp.ts` is the console's side: `lspChannel` (a call as an `LspChannel`), `serverFor` and `workspaceOf` (the nearest folder with a root marker), and `shareServer` (one server for all the editors of a workspace). `FileEditor` attaches the file's server once the editor is drawn and shows its state; it does not for files opened as another account, since the server sees the agent's files.
- Test it in a real browser: `bun run e2e:code` (`e2e/code.ts`, Chromium) opens a file, types, checks the highlighting colours against the tokens in both themes, and checks the keys, a language server over a WebSocket (diagnostics, hover, completion) and diffs. The stack itself has unit tests in `packages/ui/test/code-core.test.ts`.

## Settings

The hub's settings are pages of Settings, under the Hub heading: `settingsPages` (`src/views/settings.tsx`) reads the namespaces and registers a page for each category (`settingsCategories`: Region, Server, a plugin's namespace), with the settings' titles and keys as `keywords`, so the search of Settings' window and the palette find a setting's page. A page that shows reads them again (`onShow`, at most every 5 s): a plugin may have brought settings since. There is no settings page of Rookery's own with a navigation inside it, and none of a machine or a project: the shell's list is the only navigation.

A page (`SettingsPage`, `fill`, the rows spanning its editor group as a list does) puts everything it controls in its `PageHead`: the level as its title (a `Select` of the levels of the place shown, every project and machine, and Server; kept across the pages), the search, and "Only changed here" in the menu. It opens at the place the person is in: `registerConsole` follows `nav.workspace()` and tells the pages with `settingsPlace`; the workbench shows Settings in a window over the workspace, which stays the location. A level lists only what can be set at it. A row is the kit's `SettingRow` with `stack`: the title, the description, the control at a field's width, the key and where the value comes from under it, a bar on its edge when it is set at the level shown, and Reset, Lock and Copy in its menu. A switch or a choice saves as it changes; text gets Save and Discard while it differs. The desktop app's own settings are This app's pages in the shell, not a level here.

The person's choices the shell keeps on the hub (the navigation's arrangement, Home's and a project's layouts) go under Rookery's generic `client.` prefix as `client.crow.<key>`, opaque JSON at user, space and member scope: `views/prefs.ts` offers them as `sparrow.hub.prefs` once a read there answers, and `listedSetting` leaves every `client.` key out of the Settings pages. Rookery never references Crow, so never ask it to declare a setting for Crow; a key Crow needs is one it picks under `client.crow.`.

## Files

`src/views/files.tsx` (`filesViews`, wired by `hostViews`) is a host's Files: the browser, a file as a segment of its own, and a panel for a quick look.

- The browser is a tree of the folder shown, in the kit's `Tree`: a folder opens in place and is read the first time it opens (no drilling, no path bar). Its head is a `PageHead`: the Location popover as its title (the roots and, for a manager, "Act as"; the button names the root in one word, "/" as System), Upload and Refresh as icons where there is room, and in the "more" menu Go to a folder (a typed path), Hidden files, the Size, Changed and Mode details (the row's meta) and the sort, all kept per device. Its `search` (Find a file, behind the pane's search icon and Ctrl+F) filters the tree by name over the folders read so far, opening the folders that hold a match. Folders sort first, then by the sort. A press opens a file; a row's menu has Open, Preview, Download, Copy path, Rename (a file, by writing the new name without overwrite, then removing the old) and Delete. Dropping files on the browser, or Upload, puts them in the folder picked in the tree.
- A file opens as a `k.file` segment (`${ns}.file.edit`, `fill`): `FileEditor`, with the code editor filling its editor group to the edges in the workbench (elsewhere the console lifts the 1040px column for it, `:has(.rk-file-view)`). Its head is a `PageHead`: Save, and badges for unsaved changes and read-only; wrap as an icon; Copy, Download and Revert in the menu. Read-only for logs and files bigger than one read. A picture is shown, other binary files offer Download. A link opens its target.
- The panel (`${ns}.file`) is a read-only preview with a button to open the file whole.
- No prose in any of it: labels, badges and errors only.

## Documents

`src/views/documents.tsx` is Rookery's documents (`rookery.documents`): pages in a tree per space, edited together.

- `documentsStore` holds what was read: a level of pages per parent (`Documents.list(parent)`, the subpages of each read after, four at a time), the favourites (`client.crow.documents.favourites` through `sparrow.hub.prefs`, else on the device) and the recent pages (on the device). Collections don't watch it, so `app.tsx` refreshes them on its `onChange`.
- The `Documents` activity (`${ns}.documents`, `show: "own"`) is the person's pages: their personal space's (`Spaces.get personal`), with favourites from elsewhere pinned first. A space has its own collection (`${ns}.space.documents`). Both draw the kit's `Tree`, with Favourites and Recent on top; a page's menu (`pageMenu`) is the same wherever it is listed.
- A page (`${ns}.document.page`, for `k.document`, `fill`) is the editor on a `Y.Doc` that `DocProvider` keeps in step with the hub's replica over `Documents.sync` (`src/docsync.ts`: varuint-framed y-protocols messages on byte token 1). The person's caret and name go out as awareness; the others show as an `AvatarStack` and named carets. Versions, the outline and backlinks (`Entities.references`) are asides; restoring a version is an edit everyone sees.
- Searching either collection (`search`, `remote`) asks `Entities.search` with `schemes: ["document"]` (in the space, or every space for the person's own), whose index has the pages' text; until it answers, the titles read so far.
- Pages move with `Documents.update`'s `parent`, `after` and `before`; lists come in `rank` order. `store.move` draws the move at once and reads both levels again. The tree moves pages only while arranged (its Arrange button, then Done): a drag, marked where it would go, or Alt with the arrows (the kit `Tree`'s `arranging`, `onMove`, `canMove`). `Move to…` in a page's menu picks another parent: its space's top, a page of the space, or (with manage) another space.
- The editor has the documents' `toggle` node (a paragraph, the line that stays shown, then any blocks; `attrs.open`), written as `<details>`/`<summary>` in Markdown as the hub writes it. Folding it is an edit everyone sees; a reader folds it for themselves.
- A new page is made with an empty level-1 heading and no title: the hub titles it from its first line. The field's schema names must be the hub's (`host/src/documents/schema.ts` in Rookery), or y-prosemirror drops the nodes it doesn't know; a test holds them.
- `DocProvider` is plain code with no React: test it against the fake replica in `test/documents.test.ts`.

## Notifications

`src/views/notify.tsx` is the person's notifications on `rookery.notify`.

- `notifyStore` holds the inbox's newest page (`Notify.list`, 50 at a time, "Load older" for more) and the unread count, kept up to date by one `Notify.watch` that starts again when it ends; on each start it reads the first page again for what came meanwhile. Marking read is optimistic, and a refusal reads the inbox again. Its `onNew` gives each new one once.
- The **Inbox** (`${ns}.inbox`, a list, first among the views) counts the unread on its icon (the collection's `badge`); `app.tsx` refreshes the collection and calls `nav.refresh()` on the store's changes. Folders: All, Unread, Asks you. A row's menu opens what its link names, answers it, marks it read and mutes its kind.
- A notification's page (`${ns}.notification.page`, for `k.notification`) reads it when opened, and shows its answers as buttons until one is given. A link (`host://`, `document://`, …) opens the console's page for it, only where a page is registered `for` that kind (`linkTarget`).
- A new one is a toast: with its one answer as the button, "Answer" when it has several, else "Open". Where the person asked for a kind on the system and the console isn't in front, it is the system's notification instead.
- Settings' **Notifications** page (`in: "settings"`, under the hub) lists the kinds the person has had: a switch to mute each, and a checkbox to have it on the system too (`Preference.native`), which asks the browser's permission when turned on.

## Messages

`src/views/messages-store.ts`, `src/views/messages.tsx` and `src/views/message-text.tsx` are Rookery's conversations (`rookery.messages`).

- `messagesStore` holds the list (read with `archived: true`, again every 30 s), timelines and threads, and follows them with one `Messages.watch` over the conversations in use plus the most recent, at most 50 (`watchSet`), started again with the versions seen when the set changes or it ends. A `dropped` event (a conversation deleted, or no longer readable) takes that conversation out of the list, its timeline and its threads, and out of the set until the hub lists it again; the hub keeps the watch going for the rest, so it isn't opened again, and a watch with none left ends without an error. The hub sends no conversation event for a post, so `lastSeq`, `unread` and `mentions` of a conversation nobody has open are worked out from the messages that arrive (`take`). `open(id, seq?)` holds a timeline until the release it returns is called: the newest page, or the pages around a seq when a link names a message. A live message joins a timeline only while it reaches the newest one. `markRead` moves the position at once and never back; a message in a thread stays unread until the thread is open (`topLevel`).
- **Messages** (`ids.messages`) is a top-level collection of direct and group conversations with the count as its badge, and a space's **Channels** (`${ns}.space.channels`, for `k.space`) sits under its project. Pinning is the collection's `ops.pin`, kept per person in `sparrow.hub.prefs` (`messages.pins`), so there is no list to toggle.
- A conversation's page (`${ns}.conversation.page`) is `sparrow.message-list@1` and a composer from `@crow/ui/composer` (`@` finds people; a pick is a `[Name](user://<hex>)` link). A thread is the drill panel `ids.thread`: a side bar on the desktop, a sheet on a phone. A link with `params.message` (and `thread`) opens at that message; `message://` pages redirect to their conversation. A notification about a conversation opens it the same way (`messageParams` in `notify.tsx`).
- `MessageText` draws a message's Markdown without HTML: code, quotes, lists, links, mentions of the person marked `data-me`, and entity links as buttons to their pages.

## Issues

`src/views/issues-store.ts` and `src/views/issues.tsx` are Rookery's issues (`rookery.issues`), for spaces with a key.

- `issuesStore` follows each space's issues with one `Issues.watch({ spaces: [id] })` (`ensureSpace`, which also reads the space, its workflow states, labels and cycles) and the person's with `Issues.watch({ assignees: ["user:me"] })` (`ensureMine`). Each watch starts again when it ends; a snapshot replaces the list, `changed` and `removed` patch it. Lists come in `rank` order, byte by byte. `move` shows a move at once (`withMoves`) and keeps it shown until the hub has taken it, then puts it back with a toast if refused. Collections don't watch the store, so `app.tsx` refreshes them on its `onChange`.
- A space's **Issues** (`${ns}.space.issues`, for `k.space`, `show: "own"`, `forms: ["list", "board"]`) groups by status (lanes from the workflow states with their colours, filtered by the folder), priority or assignee. Folders: All, Active, Backlog, Done; facets: status, priority, assignee, label, cycle (by name, multi-valued through `values`). The board's Arrange moves cards (the kit's `ops.move`): the column sets the state, priority or assignee, the neighbours the manual order (`Issues.move`'s `after`, `before`, `state`). `canMove` refuses an issue the person can only view. A space without a key says it needs one and offers no New issue.
- **My issues** (`${ns}.issues`) is the same by status category, priority or project; a move takes the issue's project's first state of the category, and leaves out neighbours from other projects, since the manual order is a space's.
- An issue's page (`${ns}.issue.page`, for `k.issue`; the id can be its uuid or its key) has its title in place, its description (the document `Issue.description`, edited together through `docConnection` like a page), sub-issues, relations, comments with one level of answers and its history, and the properties beside it. A relation can name an issue in a space the person can't view: it shows its key, locked, and never counts on the other end.
- The New issue dialog is the collection's and the page's `layer`, drawn once (`drawnOnce` in `common.tsx`): two modal dialogs would each hide the other.

## Sources

`src/views/vcs.ts` (pure logic), `sources-store.ts`, `sources.tsx` (the place), `sources-code.tsx`, `sources-changes.tsx` and `sources-ui.tsx` are a project's sources: repositories, folders on hosts and linked documents (`rookery.sources`), and the version control behind a repository (`rookery.vcs`).

- A space's **Sources** (`${ns}.space.sources`, for `k.space`) lists `Spaces.sources` in the member's order (reordering is `updateSource({position})`, shown at once). A repository is a page, a folder opens the host's files, a document its page. A source the person can't reach comes back as only its kind, a label and `visible: false`: it is drawn locked ("No access"), never opened. The name is the member's `label` when set, else the title.
- **Never assume git.** A repository's tabs follow the provider's `abilities` (`repoViews`): files, locks (right after files: Lore-like locks are native and primary), working copy ("Changes" with staging, "Pending changes" without), history ("Commits" with local commits, else "History"), branches and tags, change requests, activity. `vocabOf` words the verbs ("Submit" for server commits, "Commit" for local ones). A provider is the facet `host.<hex>.vcs`, called with `api.callAs("rookery.vcs", provider, method, input)`; revision and branch ids are opaque. `vcsProviders` finds them by name or schema, since no call lists them.
- Statuses (checks), actions and their forms are drawn from data (`Statuses`, `ActionDialog`, `actionFields` maps an action's form to kit fields). `store.invoke` runs `Actions.invoke` and keeps a `Run` until the timeline's `rookery.action.resolved` event for its invocation arrives (there is no getter for an invocation); `follow(id)` is one ref-counted `Timeline.watchEvents` per repository that starts again after the last seq and refreshes changes and statuses, debounced.
- Diffs are `DiffFiles` and `parsePatch` from `@crow/ui/code`: side by side or inline on a desktop, inline and scrolling sideways on a phone.
- The fakes in `test/vcsfake.ts` (`loreLike`, `gitLike`, and `SourcesRpc`) stand for a provider each; a view is tested against both when it depends on abilities.
- `e2e/sources.ts` makes a git checkout in web-1's files root (webdev's host serves `vcs` with git on the PATH) and registers it from the project's Sources.

## Pages other modules add

A module that adds pages to the console's things mounts once per `rookery.console` facet, under the console's namespace, and registers its nodes `for` the console's kinds. It builds them from `@crow/rookery/console` (`src/console.ts`: the `Api` and `Ctx`, the page frame, `useLoad`, the profile's features and `ApplyDialog`), so what it draws looks and loads like the console's own pages. Keep that export generic: it names no module that uses it. `@crow/rookery/caps` (`src/caps.ts`) holds what the console offers on the client's bus, such as `PERSON_NAME`, and `hostHexOf`.

## Lazy modules

A heavy part ships as a lazy module next to the console's. `tools/bundle.ts` builds each entry into `dist/` and writes `dist/index.js`, the module the page mounts, whose `lazy` table names them. The console loads it with `host.loadLazy(id)`; the module provides its API on the capability bus with `host.provide`.

## Phones

Every part works at 375px wide when it lands: touch targets of at least 44px, no hover-only actions, text at 16px or more in fields on a touch screen so the page doesn't zoom.

## Tests

| What | Where | Run |
| --- | --- | --- |
| Logic and screens in happy-dom | `test/*.test.ts(x)`, drawn with `draw()` from `test/render.ts` against `FakeRpc` | `bun run test` |
| The console end to end, in Chromium against webdev | `e2e/console.ts` | `bun run e2e` |
| The editor in Chromium and WebKit, desktop and phone | `e2e/editor.ts` | `bun run e2e:editor` |
| The editor in the console in the shell, real keys and its menu, on Postgres | `e2e/editor-console.ts` | `bun run e2e:editor-console` |
| The code editor in Chromium | `e2e/code.ts` | `bun run e2e:code` |
| Documents: two windows editing one page, offline, versions, links, backlinks, toggles, search, moving pages, on Postgres | `e2e/documents.ts` | `bun run e2e:documents` |
| Notifications: toasts, the inbox's badge, answering, Settings, the phone, against webdev | `e2e/notify.ts` | `bun run e2e:notify` |
| Issues: a keyed project, New issue, the board arranged by drag and keys, an issue's page, the phone, on Postgres | `e2e/issues.ts` | `bun run e2e:issues` |
| Messages: writing, a live message, a reaction, a thread with a mention, a mention's notification opening its thread, the member (`user:mo`) writing to the owner with a mention and the owner's unread badge, notification and Mark as read, the phone's sheet, on Postgres | `e2e/messages.ts` | `bun run e2e:messages` |
| Sources: a git checkout registered from a project's Sources, its files, history and a revision's diff, branches and tags, the working copy, a change request with a comment, the phone, on Postgres | `e2e/sources.ts` | `bun run e2e:sources` |

Caret, selection, composition (IME), paste and drag need a real browser: test them in `e2e/editor.ts`, not happy-dom. Then the checks:

```sh
cd integrations/rookery && bun run typecheck && bun run test && bunx biome check --write src test && bun run build
```

The e2e runs start Rookery's webdev hub from a Rookery checkout (`$ROOKERY_DIR`, else the `deps/rookery` submodule) and serve Crow's page from `packages/web/dist`, so run `bun run build` at the root first. To look at a change, run it yourself from Rookery: `make dev-hub FRONTEND=<crow>/packages/web/dist`, or `go run ./rookery/cmd/webdev -frontend <crow>/packages/web/dist -postgres URL` (from `make pg-up` there) for projects, settings and people. Documents need the hub's extension host, which runs the replica: `e2e/documents.ts` skips without `ROOKERY_TEST_POSTGRES`, and webdev's `-postgres` mode starts the extension host with the Bun on the PATH, which must be Rookery's (1.4.3; with mise, `PATH="$(mise where bun@1.4.3)/bin:$PATH"`). Without it webdev says `live documents are off` and the e2e stops there. CI runs it on a Postgres service.
