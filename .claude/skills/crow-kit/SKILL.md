---
name: crow-kit
description: Builds and changes Crow's UI kit (@crow/kit, packages/kit), its shells (@crow/shell, packages/shell) and the views web modules draw with it, in Solid 2 on ui-sdk. Covers the part registry (sparrow.*@1 parts, ui.part, ui.override, uiFor), which part to use for each thing a view shows, the nav model (places, records, views, panels, extends), tokens and the token lint, the design rules, phones, Solid 2 pitfalls (cell, the deferred flush, async memos) and testing. Use whenever a change touches packages/kit or packages/shell, or a module draws UI through @crow/kit.
---

# Build UI with Crow's kit

Crow's kit (`@crow/kit`, taken over from Sparrow, which keeps only the protocol and the client) is a kit of named, overridable parts (`sparrow.*@1`) and a nav model. Web modules draw with the
parts and register places, views and panels; a shell decides how all of it looks and may replace any part. The
behaviour of overlays and controls comes from ui-sdk, which has a skill of its own (`node_modules/@ui-sdk/core/skills/ui-sdk` after `bun install`).

## Read first

- `docs/ui.md` is the contract: section 2 for parts and layers, section 3 for the kit's parts and their props,
  section 4 for fields, section 5 for places, views and navigation. Where the code and the spec differ, the spec
  wins and the code is the bug.
- `packages/kit/src/`: `parts.ts` (the registry), `kit.tsx` (the default for every part), `types.ts` (their props),
  `nav.ts` (contributions and navigation), `fields.ts` (field kinds), `area.tsx` (the place area), `menus.tsx` (context menus), `root.ts` (the
  page's one root and the handles), `cell.ts`.
- The shells: `packages/shell/src/immersive.tsx` (Solid) and the console in `packages/shell/src/hub-ui.ts`, with
  `settings.ts` and `sign-in.ts`. Their string templates are being ported to Solid parts; don't add new ones.
- The styles: `packages/kit/src/sparrow-ui.css`, everything under `.sp-ui` with `sp-*` classes and `--sp-*` tokens.
- `docs/plans/design-system.md` says where the kit is heading and where each part belongs (Sparrow, Rookery or Crow).
- For ui-sdk, read `node_modules/@ui-sdk/solid/docs/llms.txt` (at the repository root) and then only the component pages you need.

## Parts

- **Every widget is a part.** A new one registers in `kit.tsx` with `def('sparrow.<name>@1', impl)`, gets its props
  type in `packages/kit/src/types.ts` (added to `KitParts`), a row in `docs/ui.md` section 3, tests, and a playground page. A
  module's own parts are `<namespace>.<name>@1`, registered with `ui.part(name, Default)`.
- A module gets its handle with `uiFor(host)`, the client's own code with `shellUi()`. Everything a handle registers
  is removed when it is disposed.
- `ui.override(name, (props, Next) => ...)` replaces a part; `Next` draws the layer below. Shell rank beats module
  rank beats the default; within a rank the latest wins. Overrides are live.
- The props of a part are its contract. A change that breaks callers or overrides is a new major, `@2`.
- **Use a part, don't build one.** If a part lacks something, add a prop or variant to the part, not a one-off in a
  view or module.

| A view shows | Use |
|---|---|
| An action | `Button`; icon only: `IconButton` (its `label` is its name and tooltip) |
| A record's or section's actions | `Actions`: one or two buttons and a "more" menu, destructive ones in the menu (section Record head actions) |
| A few actions on an item | The part's `menu` prop (`Table`, `Rows`/`ListRow`, `Tabs`, `Tree`, a record's or place's `menu`/`actions`), else `Menu` beside it plus `itemMenu` on the item; never buttons that appear on hover |
| A short status | `State` (a dot and a word); a count or kind: `Badge` |
| A message about the view | `Callout` |
| Nothing to show | `Empty`: a title, one short line at most, and the action that starts it |
| A figure | `Stat` |
| Facts about one thing | `Props` |
| A list of things | `Rows`; with columns, sorting, selection or reordering: `Table` (give it `persist: "<namespace>.<view>"` so its sort and column widths are kept). Both are the one list system of docs/ui.md 3.5: keys, selection, virtual rows past 100, and `loading`/`error`/`empty` states; never a list of your own |
| One value read-only | `Value` with the field's `FieldSpec` |
| An input | `Field` around a field kind's control, or a whole `Form` from `fieldsFor(schema)` |
| Sections of one thing, one at a time | `Tabs` (with panels, or the strip alone); a few modes of one view: `Segmented` |
| A short task over the view | `Dialog`; a yes or no: `ui.confirm`; one value: `ui.prompt` |
| A task in steps that takes the window | `Flow` with `createSteps` |
| Feedback after an action | `ui.toast` |

## Record head actions

A record's head, a section's end or a table row with several actions uses `Actions` (`sparrow.actions@1`,
docs/ui.md 3.6), never a row of buttons:

- Give it every action as `MenuItem`s, with `primary` on the one or two that are done most and `danger` on the
  destructive ones. It shows the primary ones (else the first safe one) as buttons, up to `max` (default 2), and the
  rest in a menu; destructive actions are always in the menu, last.
- `label` names the menu ("atelier actions"). In a table row use `max={1}`.
- Hand the same items to the record's `menu`, so its context menu has them too. The immersive shell's chrome holds
  no actions: a record's actions are in the head its view draws.

## Context menus

The browser's context menu never shows in a shell (docs/ui.md 3.4). An item's actions are declared once and are both
its menu button and its context menu (right-click, long press, Shift+F10, the menu key):

- Hand them to the part: `Table`'s `menu(row)`, `ListRow`/`Rows` items' `menu`, `Tabs`' `menu(tab)`, `Tree`'s
  `menu(node)`, a `PlaceRecord`'s `menu`, a place's `actions` (its sidebar row and immersive tile).
- Anything else: `ref={itemMenu(() => actions)}` on the element, or `<WithMenu items={...}>` around it. A function
  is read when the menu opens and gets the element it was opened on. `openMenu(at, items)` opens it from code.
- `sparrow.context-menu@1` is for an area with nothing focusable in it (it adds a tab stop); don't wrap rows in it.
- Text fields, editables and selected text get the kit's Cut/Copy/Paste/Select all menu; on touch the OS keeps
  long presses on text. An editor that wants its own menu calls `preventDefault()` on `contextmenu` in its handler;
  a canvas that needs the browser's sets `data-browser-menu`.
- Don't add `onContextMenu` handlers that open menus of their own, and don't call `longPress` for menus.
- A new shell calls `bindContextMenus()` once and disposes it on unmount.

## Places, views and navigation

The contract says where the person is and what can be shown, never how it looks (docs/ui.md section 5).

- A **place** is a top-level destination: `{ id, label, icon, view | views, records?, actions?, layer?, extends?,
  section? }`. `records` are the things a renderer may list under it; each opens its `ref`. `actions` are what can
  be done at the place itself. `layer` holds the dialogs its actions and menus open, since a renderer may list
  records without drawing `view`.
- A place root made of several screens gives `views: [{ id, label, icon?, when?, render, records?, noun?, enters? }]`
  instead of `view`: the shell draws them as the root's lenses (⌘1 to ⌘9, the palette's `:`, remembered, in the
  trail and history). `nav.go(place, { view })` opens one. Never draw a segmented control or tabs of your own for it.
- A **view** draws refs of one kind: `{ id, for, label, icon?, order?, fill?, render }`. A kind may have several,
  from several modules. `ui.renderer()` says which renderer draws them (`immersive` or `console`); in the immersive
  one a view leaves out the detail the console is for. `fill` marks a view that is one big surface.
- A **panel** is opened and closed through navigation: from an action or a menu with `nav.openPanel(id, ref)`, and
  the shells list every panel in the palette about the thing shown. There is no rail of panel buttons; a panel
  closes with Escape or its close button. **Commands**, **status items** and **widgets** are the other contributions.
- `extends: 'overview' | 'nodes' | 'access' | 'settings'` makes a place a tab of one of the shell's own screens, and
  `section: 'manage'` lists it with them.
- Modules move only through `nav`: `go(place, { view })`, `open(ref, { view, place, as })`, `up`, `back`, `forward`,
  `setView`, `setLens`, `openPanel`. They never touch the page URL or history, and never choose how a move is shown.
- The shell draws the history arrows, the trail, the lenses, a thing's view tabs and the panels for every place, and
  lists commands in its palette. A view never draws its own back button, title, trail, view switch or commands menu
  (docs/ui.md section 5, the opening lists).
- Keep the chrome small. The console's head is the history, the trail, Search and Immersive; lenses are headings in
  its sidebar over their views, and a place root's views are entries under its row. The immersive head is back and
  the title; a thing's views are a rail of icon tiles at the start edge (the lens that is on, the rest under "more"),
  and no actions are in the chrome. A view's own tools in the immersive renderer go on its end rail through
  `ViewRail` and `RailButton`, and nothing else does.
- Hubs are listed, switched, added and removed only in Settings > Hubs. Don't add hub switchers or keys elsewhere;
  link to Settings (`open('settings')` in a screen, the palette's Hubs command).
- Ids and part names are in the module's namespace: its facet name without a hub's peer prefix.

## Design rules

The kit keeps its own look: a flat neutral dark, with the brand's lime as the accent, used sparingly. These rules
hold in every part and view.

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
- **No hand-rolled behaviour.** Any `role=` that ui-sdk ships (listbox, menu, dialog, tablist, switch, slider,
  radiogroup, toolbar, tree, combobox) is the ui-sdk component, drawn with `sp-*` classes.
- **Style from state.** CSS targets `data-part`, `data-slot` and state attributes (`data-open`, `aria-selected`,
  `data-highlighted`), never inline styles for state.
- **Content swaps don't animate.** Things that appear (menus, dialogs, toasts) may fade; under reduced motion
  nothing moves.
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
- Layers: `ui-sdk, reset, tokens, components, app, theme, user`. Kit CSS goes in `components`; shells and apps
  restyle from `app` or later instead of fighting specificity.
- `bun run lint:tokens` in `packages/kit/` and `packages/shell/` fails on literal colours, radii, font sizes and greys. CI runs it.

## Icons

- Icons are Lucide, generated into `packages/kit/src/icon-data.ts`. To add one, put its Lucide name in
  `packages/kit/scripts/icons.mjs` and run `bun run gen:icons` in `packages/kit/`. Don't paste SVG paths.
- Older names (`overview`, `nodes`, `more`, `home`, `grid`) are aliases there.

## Phones

- `packages/kit/src/phone.ts`: `phone()` is true for windows up to 720px wide and short touch landscapes, and sets
  `data-phone` on `<html>`. The density and type tokens switch to `--sp-phone-*` values by themselves, so most
  parts need nothing.
- Overlays use `sheetOr('popover' | 'dialog')` for ui-sdk's `presentation`, so they are bottom sheets on a phone.
  ui-sdk positions sheets; style their look, never their position.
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

## Solid 2

The kit is Solid 2 with `@solidjs/web`. These break views:

- **Writes show after the flush.** A signal's write is visible only after the next microtask. Code outside a
  reactive scope that must read its own write (registries, navigation) uses a `cell` from `packages/kit/src/cell.ts`, which
  reads current at once and still tracks. Tests call `flush()` after a write before asserting.
- `createEffect(compute, apply)` takes two functions: read in the first, write to the DOM in the second.
- `onSettled` returns its cleanup. Don't call `onCleanup` inside it or inside a ref callback.
- Don't destructure or spread `props`: reads stop updating. Use `omit` and `merge`.
- Read a prop once on purpose with `untrack(() => props.x)`.
- An async memo suspends whoever reads it; draw it inside `Loading` (and `Errored`) boundaries rather than with
  hand-made loading flags.
- `class` takes a string, an array or an object; `classList` is gone. ARIA booleans are the strings `"true"` and
  `"false"`.
- `<Show keyed>` when the child keeps running after the condition clears, as a closing popover does.

## Testing

- `bun run typecheck` and `bun run test` in `packages/kit/` and `packages/shell/` (vitest with happy-dom, on the sources: no build needed).
- Kit tests live in `packages/kit/test/kit.test.ts`. Find parts by role, `data-part` and accessible name, not by class.
  Each part gets a test that renders it and exercises its main interaction.
- ui-sdk controls render hidden form inputs (`input[aria-hidden]`); leave them out when counting inputs.
- Don't rebuild or commit `go/webclient/dist`: CI rebuilds it on main, and a pull request that changes it fails.
  To see a change in the desktop app, `cd desktop-electron && npm run dev` (live, reloads on save).
- Browser tests: `bun run e2e` in `packages/shell/` (headless, against the
  playground). Put caret, selection, drag and sheet behaviour there, which happy-dom can't see.
- Look at the change in a browser at desktop width and at 375x812 before calling it done.
