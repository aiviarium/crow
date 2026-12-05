---
name: crow-kit
description: Builds and changes Crow's UI kit (@crow/kit, packages/kit), its shells (@crow/shell, packages/shell) and the views web modules draw with it, in React 19 on Base UI. Covers the part registry (sparrow.*@1 parts, ui.part, ui.override, uiFor), which part to use for each thing a view shows, the navigation tree (pages, sections, subjects, collections, sets, panels), tokens and the token lint, the design rules, phones, React pitfalls (cells and useSyncExternalStore, keys, act in tests) and testing. Use whenever a change touches packages/kit or packages/shell, or a module draws UI through @crow/kit.
---

# Build UI with Crow's kit

Crow's kit (`@crow/kit`) is a kit of named, overridable parts (`sparrow.*@1`) and a nav model. Web modules draw with the
parts and contribute navigation nodes and panels; a shell decides how all of it looks and may replace any part. The
behaviour of overlays and controls comes from Base UI (`@base-ui/react`); the palette is `cmdk`, split panes are
`react-resizable-panels`. Everything is unstyled underneath and drawn with the kit's own `sp-*` classes and tokens.

## Read first

- `CLAUDE.md` at the repo root: the design philosophy and how to treat docs and comments. This skill adds the
  kit's specifics; where it and the code disagree, check which is right and fix the other.
- Crow's spec (aiviarium/specs, `crow/spec`: principles, navigation, customisation, widgets) states how the shells,
  lists, menus, keys and arrangement behave. `docs/ui.md` is the host API that goes with it: section 2 for parts and
  layers, section 4 for fields, section 5 for the navigation tree. Part props are in `packages/kit/src/types.ts`.
- `packages/kit/src/`: `parts.ts` (the registry), `kit.tsx` (the default for every part), `types.ts` (their props),
  `nav.ts` (contributions and navigation), `fields.ts` (field kinds), `area.tsx` (the stage), `nav-parts.tsx` (the navigation parts), `menus.tsx` (context menus), `root.ts` (the
  page's one root and the handles), `cell.ts`.
- The shell: `packages/shell/src/frame.tsx` (the frame and palette) with the layouts `workbench.tsx` (the shell; its app menu behind the mark) and `immersive.tsx` (a phone's, and full-screen where a mount asks for it) (its editor groups: the pure model `editors.ts`, drawn by `editor-area.tsx`; panel regions sized with `grip.tsx`), with the hub screens, settings and sign-in
  beside them.
- The styles: `packages/kit/src/styles/` (`00-layers.css` to `08-phone.css`, concatenated in that order by the build),
  everything under `.sp-ui` with `sp-*` classes and `--sp-*` tokens.
- For Base UI, import each component from its subpath (`@base-ui/react/dialog`) and read its docs at base-ui.com only
  for the components you need. Popups that portal out need the `sp-ui` class, since the kit's CSS is scoped to it.

## Parts

- **Widgets others reuse or restyle are parts.** A new kit part registers in `kit.tsx` with
  `def('sparrow.<name>@1', impl)`, gets its props type in `packages/kit/src/types.ts` (added to `KitParts`), tests,
  and a playground page. A
  module's own parts are `<namespace>.<name>@1`, registered with `ui.part(name, Default)`.
- A module gets its handle with `uiFor(host)`, the client's own code with `shellUi()`. Everything a handle registers
  is removed when it is disposed.
- `ui.override(name, (props, Next) => ...)` replaces a part; `Next` draws the layer below. Shell rank beats module
  rank beats the default; within a rank the latest wins. Overrides are live.
- The props of a part are its contract. A change that breaks callers or overrides is a new major, `@2`.
- **Prefer extending a part over a one-off.** If a part lacks something, add a prop or variant to it, so every view
  gets it.

| A view shows | Use |
|---|---|
| An action | `Button`; icon only: `IconButton` (its `label` is its name and tooltip) |
| A hint on hover | A tip from the page's one tip host (`tips.tsx`): `data-tip="…"` on the element (`data-tip-side`, `data-tip-keys`), `ref={tip(content)}` for rich or computed content (`whenCut()` for text cut short), or the `Tooltip` part; never the `title` attribute (the token lint fails on it). A control with no visible text (named by `aria-label`), text cut short or an `aria-keyshortcuts` it doesn't show gets its tip by itself; `data-no-tip` opts out. Tips open below; a container's `data-tip-side` turns its controls' tips (a vertical bar's buttons and the side bar's rows open beside them, and `data-tip-box` on a row lines them up at its end). Rows, tabs and icon-only controls all get one |
| A record's or section's actions | `Actions`: one or two buttons and a "more" menu, destructive ones in the menu (section Record head actions) |
| A page's own controls (a picker, refresh, view settings, a filter of what it shows) | `PageHead` with `title`, `actions`, `search` and `tools` (docs/ui.md 3.7): the shell puts them in its head, primary ones as icons where there is room and the rest in the "more" menu; never a toolbar row or a path bar of the page's own. Say where each would like to go with `place` (order, priority, anchor, `layout: "row"` for what wants width, `minWidth`); the shell moves what doesn't fit to a row under its head, and immersive puts wide ones under the title |
| A setting | `SettingRow`: the control at the row's end for a short list (a switch); with `stack`, a settings editor's row (`category`, the control under the text at a field's width, `meta` for its key and source, `modified` for a dot before the label, `marks`, a `menu` that is its context menu and a button that shows on hover). Settings and other workbench panes are inspectors: a box with `sp-inspector` lays its fields and stacked rows out as label left, control in a column at the end, and stacks them when narrow; the Settings window's body is one |
| A few actions on an item | The part's `menu` prop (`Table`, `Rows`/`ListRow`, `Tabs`, `Tree`, a record's `menu`, a node's `actions`), else `Menu` beside it plus `itemMenu` on the item; never buttons that appear on hover |
| Things in columns by state, a person moving cards between them | A collection with `forms: ['list', 'board']`, a `groupBy` with `lanes`, and `ops.move` (with `canMove`): the board's Arrange turns moving on; `Board` itself for a board that isn't a collection |
| A conversation: messages by day with an unread line, replies, reactions | `sparrow.message-list@1` (`MessageList`, with `messageRows` and `keepPlace` for the pure parts) and `sparrow.reaction-bar@1` |
| A person reorders or nests things in a tree | `Tree`'s `arranging` with `onMove` (and `canMove` to refuse, with why): a drag marked where it goes, a finger by the grip, or Alt with the arrows; only while the person arranges it, never by default |
| A short status | `State` (a dot and a word); a count or kind: `Badge` |
| A message about the view | `Callout` |
| Nothing to show | `Empty`: a title, one short line at most, and the action that starts it |
| Data a view fetches | `useLoad` (or `load` outside React) with `Loading`: loading, the failure with a retry, `isEmpty`/`empty` for nothing, and the content. A refresh that fails keeps the content up and shows its own retry above it (`refreshError`); never a per-view loading line, error box or `catch` that blanks the view. Something that may not exist is an empty value, not a failure. A store that follows a watch (not one fetch) is built on `createLoaded`, which has the same rules. State that is not a `Loaded` (a store's own `loading` and `error` flags, a stream that has not synced) is drawn with `LoadState`, which `Loading` itself draws through, so there is one line, one failure box and one retry |
| Something a module draws that may throw | `Guarded` (a box with a retry; `look="inline"` for a bar item or chip). The shell wraps pages, panels, layers, every widget and every status bar item in it; a view needs it only around a part it hosts that is not one of those |
| A figure | `Stat` |
| A live summary for a dashboard | A widget contributed with `ui.widget`, drawn with `WidgetCard`, `Sparkline`, `Gauge`, `Ring`, `Uptime`, `Meters` |
| A log | `LogViewer`; when it is all the pane shows (a side bar's Logs), `fill`: it fills the pane and its Wrap and Copy go to the pane's head |
| Facts about one thing | `Props` |
| A list of things | `Rows`; with columns, sorting, selection or reordering: `Table` (give it `persist: "<namespace>.<view>"` so its sort and column widths are kept). Both are the one list system of docs/ui.md 3.5: keys, selection, virtual rows past 100, and `loading`/`error`/`empty` states; never a list of your own. A table draws its own bordered box; don't wrap it in a card for that. A table in a narrow box (a side bar, a panel) draws as the list by itself: give its columns a `list` slot rather than a second view |
| One value read-only | `Value` with the field's `FieldSpec` |
| An input | `Field` around a field kind's control, or a whole `Form` from `fieldsFor(schema)`. A choice among values is `Select` (its list filters as you type, from the closed trigger too) or, for two or three, `Segmented`; never a native `<select>` |
| Sections of one thing, one at a time | `Tabs` (with panels, or the strip alone); a few modes of one view: `Segmented` |
| A short task over the view | `Dialog`; a yes or no: `ui.confirm`; one value: `ui.prompt`; a window of its own (Settings) is `size: 'xl'`, its body laid out by its content |
| A task in steps that takes the window | `Flow` with `createSteps` |
| Feedback after an action | `ui.toast` |

## Record head actions

A record's head, a section's end or a table row with several actions uses `Actions` (`sparrow.actions@1`,
docs/ui.md 3.6), never a row of buttons:

- Give it every action as `MenuItem`s, with `primary` on the one or two that are done most and `danger` on the
  destructive ones. It shows the primary ones (else the first safe one) as buttons, up to `max` (default 2), and the
  rest in a menu; destructive actions are always in the menu, last.
- `label` names the menu ("atelier actions"). In a table row use `max={1}`.
- Hand the same items to the record's `menu`, so its context menu has them too. The immersive bar holds only the
  page's or collection's `actions`: a record's actions are in the head its page draws.

## Context menus

The browser's context menu never shows in a shell (docs/ui.md 3.4). An item's actions are declared once and are both
its menu button and its context menu (right-click, long press, Shift+F10, the menu key):

- Hand them to the part: `Table`'s `menu(row)`, `ListRow`/`Rows` items' `menu`, `Tabs`' `menu(tab)`, `Tree`'s
  `menu(node)`, a `PlaceRecord`'s `menu`, a node's `actions` and a collection's item `menu` (its sidebar row and immersive tile).
- Anything else: `ref={itemMenu(() => actions)}` on the element, or `<WithMenu items={...}>` around it. A function
  is read when the menu opens and gets the element it was opened on. `openMenu(at, items)` opens it from code.
- `sparrow.context-menu@1` is for an area with nothing focusable in it (it adds a tab stop); don't wrap rows in it.
- Text fields, editables and selected text get the kit's Cut/Copy/Paste/Select all menu; on touch the OS keeps
  long presses on text. An editor that wants its own menu calls `preventDefault()` on `contextmenu` in its handler;
  a canvas that needs the browser's sets `data-browser-menu`.
- A host that can check spelling registers a `SpellChecker` (`setSpellChecker`); a misspelt word in a field or editable
  then gets corrections and "Add to dictionary" at the top of the text menu. Passwords and read-only fields get none.
- Don't add `onContextMenu` handlers that open menus of their own, and don't call `longPress` for menus.
- A new shell calls `bindContextMenus()` once and disposes it on unmount.

## Navigation

The contract says where the person is and what can be reached, never how it looks (docs/ui.md section 5). It is one
typed tree of **nodes**, contributed with `ui.node(node)`. Navigation goes only through this tree and the navigation
parts (`sparrow.nav-*@1`, `sparrow.collection@1`, `sparrow.collection-query@1`), so a shell that overrides them changes
all navigation at once. Never draw a sidebar, tab strip, segmented switch, list of links or back button of your own
to move between things.

- Every node: `id`, `label`, `icon?`, `order?`, `in?` (a node id, or the root slots `"apps"` (default) and
  `"manage"`), or `for?` (a ref kind: a child of every thing of that kind, drawn with the thing as `target`), `group?`
  (a heading among siblings), `purpose?` (what it is to its scope: `home`, `browse`, `operate`, `configure`),
  `when?()` (listed only while true), `badge?()` (a count above zero, or a tone and words for something unusual),
  `opens?` (`split`: picked from a side, it opens in a group of its own at that side's edge of the editors, not a tab).
- **Purposes and workspaces.** Give the children of a thing that people work inside (a host, a project) a `purpose`:
  its overview `home`, the lists and pages used there `browse`, running and watching it `operate`, setting it up
  `configure`. A thing with a `browse` child is a workspace (`nav.workspace()`): in the workbench what it has to browse is
  the local navigation in the middle of the activity bar (home, the app bar's mark above it, the search in the app bar and Settings below stay global) and
  only changes the side bar, a page drawn there; its home, then what operates it, show in the right side bar from the
  right rail's top; `fill` pages and `configure` open in the editors from its foot, and it keeps tabs of
  its own; things gone into inside it get a page strip over the editor. Keep `group` too: the immersive renderer draws
  groups and ignores purposes. Leave the hub's own places and plain lists without purposes: they stay SaaS-like. A root-level node that `configure`s is the app's own
  (Settings): the workbench shows it in a window over the current workspace (`settings-dialog.tsx`), taking every move
  into it with `nav.claim` so the location stays; `nav.levelOf(stack, i)` gives the level of a stack drawn apart like
  that. The page's point menus are drawn over a modal dialog (`openMenu` lifts its host).
- **page** `{ render, fill?, covers?, actions?, layer? }`: one destination. `actions` are drawn by the shell (workbench
  head, end of the immersive bar, palette); `layer` holds the dialogs they open. On a node `for` a kind,
  `actions(target)`, `ops.create(target)` and the `layer`'s `target` prop carry the thing, so a thing's page or
  collection declares its actions too; a page never draws a heading with its own label or a button row of its own. A page with state of its own puts its controls in `PageHead`. A `fill` page (an editor, a terminal) fills its editor group to the edges.
  The palette finds a thing's pages ("Issues — Launch Pad") from the nodes `for` its kind (`nav.pagesOf`), so a page needs no
  entry of its own there; give it `keywords` where its label alone is not what people type.
- **section**: a heading over its children, `fold?`. Usually just `group` on the children.
- **subject** `{ actions?, layer? }`: somewhere to go into with pages of its own. The hub's own places: Home
  (`hub.home`, the dashboard of the widgets with a `card` form) in `"manage"`; Mesh (`nodes`), a section of the root
  for remote machines and connecting (Peers, plus a module's machines, hosts and network with `in: 'nodes'`); and
  `settings`, a subject, its Hub access among its pages. Add to Settings with `in: 'settings'` (`order` below 0 comes
  before its own page). A module's pages in Settings go under `group: 'Hub'`, after This app's, and name what
  they hold in `keywords` so the side bar's search and the palette find them.
- **Icons**: every node has an icon of its own among its siblings and in its rail; never reuse one for two different
  things side by side (Hosts, Mesh and Peers each get theirs). A Lucide icon the kit lacks goes in
  `scripts/icons.mjs`, then `node scripts/gen-icons.mjs`.
- **collection**: a list of things from data, with `noun`, `show: 'inline' | 'own'`, `items(q, target)`, and its
  query (`search`, `filters`: folders, facets, toggles; `sort`, `groupBy`), `columns`, `actions`, `bulk`,
  `groupActions`, `ops` (create, rename, pin, archive, remove with `restore` for Undo, reorder, move while arranged
  on a board), `limit`, `layout`, `forms` (what the person may switch between: `['list', 'board']`), and
  `page` to draw something other than the default body. `inline` lists the items in the navigation (chats, a host's
  sessions) and as a shelf at home; `own` is one entry that opens a page with the collection drawn by the shell
  (the layout picks it with `formFor`: a table in the workbench, tiles in immersive; leave `layout` unset). Items are `{ id, label, icon?, avatar?, people?, meta?, status?, unread?,
  pinned?, archived?, dirty?, ref?, open?, menu?, fields?, children? }`; one with a `ref` opens that thing.
- **set**: the working set (open files, terminals), drawn as tabs or rows by the shell.
- A **thing** (a ref opened from a collection) whose kind has more than one child is a level of its own; with one
  page it shows that page and the navigation stays put.
- A **panel** opens through `nav.openPanel(id, ref)` from an action or menu, and from the palette. **Commands**,
  **status items** and **widgets** are the other contributions.
- **A person's arrangement** (docs/ui.md 5.13): order, moves within a level, removed entries, groups of their own,
  pins, and how each place opens and shows are data over the contributions (`nav.custom()`, `nav-custom.ts`), keyed by
  ids; the model applies them, so never sort or filter a level yourself. Say what may go where as data: `fits` on a
  node, `accepts` on a section or subject, `fixed` for what stays, `opensAs` and `shows` for the choices offered.
  Customise mode (`nav.customising()`) is in place: `NavLevel` with `arrange` draws the level for arranging,
  `bindArrange` makes what `slotData` marks draggable, and nothing drags outside it. Shells mark every entry and
  group they draw with `slotData`; the frame keeps the arrangement with `keepCustom` (device, and `sparrow.hub.prefs`).
- **Widgets** (docs/ui.md 5.14): a module contributes a widget as data with `ui.widget(…)` (forms, grid `size`,
  `fits`, `needs`, `settings` as `FieldSpec`s, `when`, `render({ form, config, context })`); it never draws a
  dashboard of its own. A view with widgets makes a `WidgetArea` and a board (`createWidgetBoard`), draws it with
  `WidgetDashboard` or places `WidgetZone`s itself, and keeps the layout with `keepWidgetLayout`. Editing is in place,
  and `widgetVerdict` decides what goes where, as the navigation's arrangement does.
- Modules move only through `nav`: `go(id)`, `open(ref, { from?, page?, as? })` (`from` is the collection or node it
  is opened from, default what is shown), `setPage(id)`, `up`, `back`, `forward`, `openPanel`. They never touch the
  page URL or history, and never choose how a move is shown.
- Both layouts draw their top bar with `sparrow.app-bar@1` (`mark`, `trail`, `center`, `end`; `window` when it is a
  frameless desktop window's title bar). A shell restyles both bars by overriding it; there is no status bar, and status
  items sit at the end of the workbench's app bar.
- The shell draws the history arrows, the trail, the title, the level and the panels, and lists destinations,
  collection items and commands in its palette. A page never draws its own back button, title, trail, page switch
  or commands menu.
- Both layouts draw one structure through `NavLevel`: the workbench's side bar (`form="sidebar"`, `"drawer"` in a
  sheet on a phone) lists the root's sections, rows and inline collections as a tree, never drilling: Home first on its
  activity bar (outside workspaces only; a workspace is left through the trail), then one view per root group (and one
  per top-level collection in no group, whose side bar is its list, Projects first; don't group Machines-like
  collections under the module that adds them, put them in Mesh); collections with a page of their own and subjects
  fold out under their rows, and a thing with pages opens under a strip of them over the editor; a collection
  whose items open in a panel names it with `beside` and gives its items a `ref`, and is then a tool of its scope in
  the right side bar, not a row on the left (don't open panels from an item's `open` for that); immersive home (`"home"`) shows a shelf
  per section and per inline collection; inside a subject or thing the level is a rail of icon tiles at the start edge
  (`"rail"`), each section a box that folds. A page's own tools in immersive go on its end rail through `ViewRail`
  and `RailButton`, and nothing else does.
- Settings is only on the workbench's gear and in the immersive menu, never a row of a view. Home is the one dashboard:
  a module gets on it with a widget, never a screen of its own; the hub's details are Settings > About, and a module's
  word about itself is a page `in: "settings"`.
- Hubs are listed, switched, added and removed only in Settings > Hubs. Don't add hub switchers or keys elsewhere;
  link to Settings (`open('settings')` in a screen, the palette's Hubs command).
- Ids and part names are in the module's namespace: its facet name without a hub's peer prefix.

## Design rules

The kit keeps its own look: a flat neutral dark, with the brand's lime as the accent, used sparingly. These are the
defaults behind `CLAUDE.md`'s "quiet UI"; break one when a view is clearly better for it, and say why.

- **Labels hold the meaning.** Text in a view is titles, labels and values. Leave out subtitles, paragraphs above
  lists and help text that repeats the label. An empty state has a title and at most one action.
- **No explanatory prose in views.** Labels, titles and errors only; a destructive confirmation says in a short line
  what is lost. No hint lines, field help or descriptions. A rule the person must follow is drawn instead: a stored
  secret has no edit action, a secret in use has no delete.
- **Indicators mark the unusual.** A count shows when it is above zero; a state while something is wrong or running.
- **A view shows what the person can change.** A setting or action they can't use is hidden, not disabled.
- **A selection is a fill.** Selected rows, current nav items, active tabs and segments take the `--sp-active`
  fill and step up in text colour. No edge bars, underlines or weight changes, so nothing reflows.
- **Hover lightens.** Rows, nav items and text buttons lighten; icon-only buttons show a faint `--sp-hover` fill.
- **The accent is for a few things:** the primary action, focus rings, checked controls and the live dot. Not for counts, tags, menu checks or selection.
- **No hand-drawn icons.** Icons come from the Lucide set through `Icon` and the icon table. An icon-only control
  is an `IconButton` with a `label`.
- **No hand-rolled behaviour.** Any `role=` that Base UI ships (menu, dialog, tablist, switch, slider, radiogroup,
  toolbar, combobox, select) is the Base UI component, drawn with `sp-*` classes. The tree and the list system are
  the kit's own (`data.tsx`), and so is the tooltip (`tips.tsx`): one host for the whole page, which Base UI's
  per-trigger tooltip can't be.
- **Style from state.** CSS targets `data-part` and state attributes (Base UI's `data-open`, `data-highlighted`,
  `data-checked`, plus `aria-selected`), never inline styles for state.
- **Content swaps don't animate.** Things that appear (menus, dialogs, toasts) may fade, where they stay: nothing
  slides, scales or grows into place, so the first frame drawn is already in line. Sheets are the exception, sliding
  in from their edge. Under reduced motion nothing moves.
- **Comfortable by default.** Rows are 36px, 44px in lists and tables, with room around sections; the person's
  density setting makes it compact. Make room by removing or merging chrome, not by shrinking it.
- **Phones are supported from the start.** A part works at 375px wide when it lands: 44px touch targets, nothing
  that only hover reveals, long-press for a row's menu (through `menu` or `itemMenu`, section Context menus).

## Tokens and the lint

- Colours, radii, font sizes, control and row heights come from `packages/kit/src/tokens.css` (`--sp-*`), never
  literals. Use the semantic name (`--sp-text-3`, `--sp-radius-md`, `--sp-fs-label`, `--sp-row`), not a value
  that happens to match.
- Text in the accent colour is `--sp-accent-text`; `--sp-accent` is for fills. Soft tints are
  `--sp-accent-soft` and `--sp-<tone>-soft`.
- Themes are `data-theme="dark"` (default) and `data-theme="light"`. Check both.
- Backgrounds use the layers, not the solid names: `--sp-layer-0` (ground) to `--sp-layer-3` (anything floating:
  menus, dialogs, tooltips) and `--sp-layer-field`. They are opaque by default and let the backdrop through when the
  person turns the panels' transparency on; check a new surface over the playground's Wallpaper backdrop at full transparency, with Chrome above on and off.
- Layers: `base-ui, reset, tokens, components, app, theme, user`. Kit CSS goes in `components`; shells and apps
  restyle from `app` or later instead of fighting specificity.
- `bun run lint:tokens` in `packages/kit/` and `packages/shell/` fails on literal colours, radii, font sizes and greys, and on native `title` tooltips. CI runs it.

## Icons

- Icons are Lucide, generated into `packages/kit/src/icon-data.ts`. To add one, put its Lucide name in
  `packages/kit/scripts/icons.mjs` and run `bun run gen:icons` in `packages/kit/`. Don't paste SVG paths.
- Older names (`overview`, `nodes`, `more`, `home`, `grid`) are aliases there.

## Phones

- `packages/kit/src/phone.ts`: `phone()` is true for windows up to 720px wide and short touch landscapes, and sets
  `data-phone` on `<html>`. The density and type tokens switch to `--sp-phone-*` values by themselves, so most
  parts need nothing.
- Overlays use `sheetOr('popover' | 'dialog')` to pick their presentation, so they are bottom sheets (Base UI's
  `Drawer`) on a phone. Style a sheet's look, never its position.
- Touch: `packages/kit/src/gestures.ts` has `longPress`, `edgeSwipe` (back) and the pure decisions `swipeBack`, `rowSwipe`,
  `lockDirection`. Test the decisions as functions.
- On a phone: 44px hit areas, 16px text in fields, nothing revealed only by hover, and no tables squeezed to
  letter-wide columns (they scroll sideways).

## Playground

- `/playground/` on any hub or webdev, or `bun run playground` in `packages/shell/` (port 7944, rebuilds on change).
- Every part gets a page in `packages/shell/src/playground/pages.tsx`: its states, sizes and keys. The props table
  comes from `packages/kit/src/types.ts`; run `bun run gen:props` in `packages/shell/` after changing it. A test fails if a part has no page.
- A module's own pages are parts named `<namespace>.playground.<page>@<major>`.
- Use the phone frame and both themes before calling a part done.

## React 19

The kit is React 19 with `react-dom/client`. What trips views up:

- **Shared state lives in cells, not component state.** Registries, navigation and stores are driven from plain code
  (a module's factory, an event handler) that must read its own write at once. Use a `cell` from
  `packages/kit/src/cell.ts` (`get`/`peek`/`set`/`subscribe`) and read it in a component with `useCell(c)`; a store with
  many cells notifies through a `StoreHub` and components read it with `useVersion(hub)`. Both sit on
  `useSyncExternalStore`, so don't copy a cell into `useState`.
- `key` is reserved by React, so list parts take `rowKey` (`<Table rowKey={(r) => r.id} />`).
- Effects list their dependencies; a subscription returns its cleanup from `useEffect`. Don't read a ref's
  `.current` during render.
- Parts are plain components: overrides get `(props, Next)` and draw `<Next {...props} />`. Spreading props is fine.
- Class names go through `cx(...)`; ARIA booleans can be real booleans.
- `mount(el, () => <View />)` (in `area.tsx`) mounts a view with `createRoot` and returns the unmount.

## Testing

- `bun run typecheck` and `bun run test` in `packages/kit/` and `packages/shell/` (vitest with happy-dom, on the sources: no build needed).
  Tests set `globalThis.IS_REACT_ACT_ENVIRONMENT = true`, render with `createRoot` and wrap renders and updates in
  `act(...)` from `react`.
- Kit tests live in `packages/kit/test/kit.test.ts`. Find parts by role, `data-part` and accessible name, not by class.
  Each part gets a test that renders it and exercises its main interaction.
- Base UI controls can render hidden form inputs (`input[aria-hidden]`); leave them out when counting inputs.
- To see a change in the desktop app, `cd desktop-electron && npm run dev` (live, reloads on save).
- Browser tests: `bun run e2e` in `packages/shell/` (headless, against the
  playground). Put caret, selection, drag and sheet behaviour there, which happy-dom can't see.
- Look at the change in a browser at desktop width and at 375x812 before calling it done.
