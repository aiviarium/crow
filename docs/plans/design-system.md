# Sparrow as the design system and core shell

Status: decided (open questions answered), not implemented yet.

Scope for now: Sparrow and Rookery (phases 0 to 4). Crow only gets the high-level UI parts it will need, so they survive Nocturne being archived. Its features come later and aren't planned here.

## Goal

Together, Sparrow and Rookery should cover about 90% of what Nocturne does, so that Crow only adds what is truly its own.

- **Sparrow** becomes the design system and the core shell.
  - Its kit is the core version of Nocturne: the common widgets, taken from Nocturne and polished to Sparrow's look.
  - Its shells (immersive and console) get everything a proper core shell needs.
- **Rookery** keeps what is platform-level: hosts, machines, mesh, services, projects, people, plugins, settings, terminals and remote desktops. It builds these from the kit and stops hand-rolling generic widgets.
- **Three levels.** Sparrow holds the core components. Rookery holds the mid-level parts that Crow and other consumers need. Crow later holds the high-level feature packages built on both. These are examples, not a full list:
  - agent systems
  - a herdr integration
  - VCS
- **Crow starts over.** The Crow repo gets a fresh history on a new empty branch, keeping nothing from the old code. Nocturne gets archived.
- **Left out** for now: the parts that aren't implemented well enough. This includes the query builder.

Along the way the code should use ui-sdk and Solid 2 the way they are meant to be used. The skills for both are installed, so every session builds the same way.

## Where things stand

**Sparrow** (`client/src/ui`)
- The part registry is sound: named, overridable `sparrow.*@1` parts with default, module and shell layers.
- The nav model is also sound: places, records, views, panels, `extends`.
- The kit is small: Button, IconButton, Menu, Badge, State, Callout, Empty, Stat, Props, Rows, Table, Field, Form, Dialog, Flow, Confirm, Prompt and Toasts, plus 11 field kinds.
- ui-sdk is used in 3 places only: dialog, select and menu. Switch, tabs, toasts, the omnibox, the context menu, tooltips and checkboxes are hand-rolled.
- About 2,600 lines of the shell are `innerHTML` string templates:
  - `hub-ui.ts`: the console chrome, the hub screens and the connect dialog.
  - `settings.ts`.
  - `sign-in.ts`.
- `HubScreen.render(el, ctx)` is a string seam, so neither a module nor a shell can reuse or override the hub screens.
- Tokens (`--sp-*`) are dark only, with 17 hard-coded colours.

**Rookery** (`web/src`, about 12.7k lines)
- It doesn't depend on Nocturne and imports no ui-sdk directly.
- It works around kit gaps:
  - `DataTable`, a second table system next to the kit's `Table`.
  - `tabbed()`.
  - About 38 raw `<select>`, `<input>`, `<textarea>` and `<pre>` elements.
  - About 80 inline styles.
  - Its own `SchemaForm`.
  - Key-value row editors.
  - Log `<pre>` blocks.

**Nocturne** (about 40k lines, 859 passing tests)
- Built on Solid 2 and ui-sdk, with `nc-*` classes.
- It has tokens with light and dark themes and a token lint, Lucide icons, and a gallery, examples and a demo.
- Its parts are complete and tested.
- The newest areas are still changing: WidgetBoard, Composer zones, HoverCard and sidebar sections.
- `createShell` (1,582 lines) is a monolith with a nav model of its own.

**Crow**
- It doesn't import Nocturne. `@crow/ui` is Nocturne's ancestor, still on Solid 1.9.

## Decisions

1. **Keep Sparrow's look, and make it more customizable.** The console look is already close to a port of Nocturne.
   - Sparrow's design reads better, so the values stay Sparrow's.
   - From Nocturne we take:
     - token scales with semantic names
     - a light theme through `data-theme`
     - an accent that can be overridden
     - the token lint
     - `data-part` and state attributes for styling
     - cascade layers (`@layer ui-sdk, reset, tokens, components, app, theme, user`)
     - Lucide icons generated into a table
   - Classes stay `sp-*` and tokens stay `--sp-*`.
   - Styling is customizable through documented tokens, which a hub, shell or app can override:
     - surfaces, text, lines and tones
     - accent
     - radius, density (row and control heights) and type
   - Themes are token sets. Dark is the default. A light set ships so we can check that overriding works.
   - Parts expose `data-part` and state attributes, so a theme can restyle a part without forking it.
2. **Every widget is a part.** New widgets register as `sparrow.<name>@1` in the kit, so shells and modules can override them as today. Each gets a spec entry in `docs/ui.md` section 3, with its props.
3. **Behaviour comes from ui-sdk and is never hand-rolled.**
   - Any `role=` that ui-sdk ships becomes the ui-sdk component: listbox, menu, dialog, tablist, switch, slider, radiogroup, toolbar, tree, combobox.
   - Sparrow renders the parts and keeps its data-driven props, as Nocturne does.
   - The spec keeps saying ui-sdk is usable but not part of the contract.
4. **Drills and navigation are the most important things to bring over from Nocturne.** They go into Sparrow's nav model, not as Nocturne's `createShell`.
   - Sparrow keeps its places, records, views, panels and `extends`.
   - We add Nocturne's navigation concepts to that model:
     - scopes you drill into, with a place's `enters`
     - groups: headings over places and over a thing's views, with ⌘1–9 for the views
     - the trail in the view header, with a stepper
     - history as one list of stops, with ⌘[ ⌘]
     - sidebar sections with entries
     - drillable panels that cover the view
   - Also from Nocturne's shell:
     - the command palette
     - the panel rail and docked panels
     - resizable splits with stored widths
     - appearance (theme and accent)
     - the keyboard model and Esc stack
5. **The shells become Solid end to end.**
   - `HubScreen` returns a component, so both shells share the hub screens and they become parts.
   - The data and logic in `settings.ts` and `sign-in.ts` (`commitConfig`, grants, `appSettings`, the sign-in step machine) are framework-free and stay. Only the drawing is ported.
6. **Size stays in check.**
   - The kit ships in every client's runtime, so heavy parts load lazily as their own runtime entries, such as code highlighting.
7. **Nocturne is the reference while we port, then it's archived.** We port from it; we never depend on it.
8. **Phones are supported from the start, not added at the end as in Nocturne.**
   - **Every part is phone-ready when it lands.** Touch targets of at least 44px, no hover-only actions, long-press for row menus, swipe where a list has row actions. Its playground page and tests cover phone width. A part that doesn't work on a phone doesn't merge.
   - **Overlays adapt.** On a phone, a dialog, menu, popover or select becomes a bottom sheet with detents, and panels open as full-height sheets.
   - **The phone shell builds on the immersive shell.** Its tiles, crumbs and one-thing-at-a-time sheets already suit a phone. From the console it takes the sidebar's sections and entries, as a drawer. Drilling pushes a screen with a back gesture. The trail collapses to a back button and a title. The command palette becomes a full-screen search, and a bottom bar holds the hub's main screens.
   - **Today's rule goes.** At the moment the console is chosen below 720px; that is replaced by the phone shell.
   - **Tokens carry a phone scale** (row height, control size, type size), switched by `data-phone`, in the way Nocturne's `lib/phone.ts` does it.
   - **Tested on a real phone size**, as well as with the browser's mobile emulation: the desktop app's mobile view, a phone browser against webdev, and a Playwright mobile project in the e2e tests.
9. **The rich-text editor is a text field first.**
   - It behaves like a well-made text field: typing, selecting, undo, paste, IME, spellcheck, and caret movement on desktop and phone are exactly right before anything else is added.
   - On top of that it offers Notion-like features, each one optional:
     - a `/` menu
     - `@` mentions
     - `[[` page links
     - headings, lists, quotes, callouts and to-dos
     - tables, images
     - block drag
     - markdown shortcuts, and markdown in and out
   - A field can turn features off. The simplest use is a multi-line text field with formatting.
   - Nocturne's editor (2,242 lines, ProseMirror and Yjs) was buggy. It's a reference for the feature set, not code to copy:
     - **Rebuilt in smaller pieces:** the core field, then one ProseMirror plugin per feature.
     - **Tested in a real browser** (Playwright on Chromium and WebKit, including mobile) for the caret, selection, IME, paste and drag, which happy-dom can't see.
     - **Collaboration (Yjs) is optional**, added on top of a field that already works without it.
     - **Phone-ready** from the start (decision 8).
   - It's a mid-level part in Rookery, since documents and mentions are Rookery's. Its plain-text core could later become the kit's `richtext` field kind.
   - **Code editing stays out.** It belongs to Crow for now, and no code editor goes into Sparrow or Rookery.
10. **A UI playground.** Sparrow gets a playground you can start or open to check every part and how the parts work together. It's described under "Playground" below.

## Where each part goes

**Sparrow kit (core)**

| Area | Parts | From |
|---|---|---|
| Primitives | Icon (Lucide), Button, IconButton (tooltip from label), Badge/Count/Chip, Avatar/AvatarStack/Identicon, StatusDot/State, Kbd, Truncate, Skeleton, Spinner/Progress, Callout, EmptyState, InfoTip | Nocturne; ui-sdk avatar and progress |
| Controls | TextField, TextArea, NumberField, Switch, Checkbox, RadioGroup, Segmented, Slider, Select, Combobox, SearchField, TagInput, DatePicker/TimeInput, PasswordInput, InlineField | Nocturne on ui-sdk |
| Overlays | Popover, Menu/DropdownMenu/ContextMenu, Dialog, Sheet/Drawer (the `panel` renderer), Tooltip, HoverCard, Toasts on ui-sdk toast, Confirm/Prompt on alert-dialog | Nocturne |
| Layout | Page/ViewHeader, Section, Card, Tabs, Split/Resizable, Accordion/Collapsible, Toolbar | Nocturne; Rookery's `Section`/`Page` |
| Data | DataTable (one table: sort, select, reorder, inline search, filter slot, group rows, row menu, virtualised), RowList/ListRow, PropertyList, FilterBar, SelectionBar, Tree, Stat/StatCard | Nocturne + kit `Table` + Rookery `DataTable` |
| Text and code | CodeBlock, LogViewer, JSON viewer, CopyBlock | Nocturne; Rookery `CopyBlock` |
| Fields and forms | all 16 field kinds (adds currency, ref, richtext, blob, vector), `fieldsFor`, Form, SchemaForm (from Sparrow annotations), key-value row editor, SettingRow | Sparrow fields + Nocturne + Rookery `SchemaForm`/`EnvEditor` |
| Widgets | Widget, Sparkline, Gauge, Ring, Uptime, Meters, for the existing `widget` contributions | Nocturne |
| Navigation | Nav tree, sidebar sections with entries, Trail and stepper, ScopePath, history arrows, drill panels | Nocturne shell |
| Data loading | `load()`/`Loading` folded into Solid 2's async memos and `Loading`/`Errored` boundaries | Rookery `load.ts` |

**Sparrow shell (core)**
- Hub screens become Solid parts: overview, nodes, linked hubs, access, settings, secrets.
- Connect dialog and sign-in, built on `Flow` with `createSteps`.
- Console chrome in Solid.
- A command palette shared by both shells. The omnibox becomes this palette.
- Panel rail, resizable sidebar and panels.
- Appearance settings: theme, accent.
- Keyboard model, Esc stack, and key help.
- The phone shell (decision 8), built from the immersive shell.
- The switcher.

**Rookery (platform)**
- All place views, flows and editors stay: hosts, machines, mesh, services, provisioners, projects, people, plugins, settings, features, rollout, add-host, invites.
- `Terminal` and `DesktopView` (noVNC) stay. They're bound to host RPC and credentials.
- Rookery also holds the mid-level parts that Crow and other consumers build on:
  - the rich-text editor (decision 9), lazy, for documents with `@` mentions
  - people and space pickers
  - activity, notification and comment parts
  - a settings UI for any plugin
- Its generic workarounds move to the kit: `DataTable`, `tabbed`, `CopyBlock`, `SchemaForm`, row editors, log blocks, raw elements, inline styles.

**Crow (new repo history; for now, UI only)**

These high-level UI parts move from Nocturne into a Crow UI package, built on the Sparrow kit:
- Chat and agent UI: ChatMessage, ToolSteps, ApprovalCard, ChatMedia/MediaViewer, Composer, EffortMenu, ContextWidget/RateWidget.
- DiffView and code editing.
- Board (kanban).
- WidgetBoard and WidgetGrid.
- Dictation.
- The editor's AI assistant, as an extension of Rookery's editor.

The features that use them (agents, herdr, VCS and others) come later.

**Left out**
- QueryBuilder.
- Charts beyond the small widgets.
- Nocturne's `createShell` as a whole (its drill and navigation concepts do come over), Dock, PhoneFrame.

## Phases

Each phase lands as a few PRs. Each PR has tests ported from Nocturne's suites and its spec entries, and goes through review in the browser (webdev) before merging. Review covers desktop and phone width.

**0. Groundwork (Sparrow)**
- Install the skills (see Skills).
- Tokens:
  - scales with semantic names
  - a light theme
  - the accent override
  - replace the 17 literal colours
  - port `lint-tokens` and run it in CI
- Cascade layers and `@layer ui-sdk`.
- Lucide icon generation, replacing `ICONS`.
- Part conventions: `data-part`, state attributes, no inline style for state.
- Phone groundwork:
  - the `data-phone` switch and the token phone scale
  - the bottom-sheet behaviour that overlays share
  - touch and gesture helpers from ui-sdk (`gesture`) and Nocturne's `lib/` (swipe, long-press)
  - a Playwright mobile project in e2e
- A first phone shell: the immersive shell's home, places and sheets at phone width, with a back button and a bottom bar. Phase 3 completes it.
- The playground's first version (see "Playground"), with a phone-width frame from day one.

**1. Primitives, controls and overlays on ui-sdk**
- Port the primitive, control and overlay rows above.
- Replace the hand-rolled switch, segmented control, toasts, confirm and prompt, and the omnibox input.
- Field controls move onto the new controls.

**2. Data, text and forms**
- One `DataTable` that merges the kit's `Table` with Rookery's: search, filter, groups and virtualisation.
- RowList, PropertyList, FilterBar, SelectionBar and Tree.
- CodeBlock, LogViewer and JSON viewer.
- The missing field kinds, SchemaForm, and the row editor.
- Widget parts.

**3. Navigation, drills and the shell in Solid**
- Nav model: scopes and drilling, groups, history stops, trails, sidebar sections and drill panels, specified in `docs/ui.md` section 5.
- `HubScreen` returns a component.
- Port the console chrome, hub screens, connect dialog, settings editors and sign-in from string templates to Solid parts.
- Add the command palette, panel rail, resizing, appearance, keyboard model and Esc stack.
- Complete the phone shell:
  - drills as pushed screens with a back gesture
  - the sidebar as a drawer
  - full-screen search
  - panels as sheets
  - the hub screens laid out for a phone

**4. Rookery onto the kit**
- Delete `DataTable`, `tabbed`, `CopyBlock`, the row editors, the raw elements and most inline styles.
- Move `load()` onto Solid 2 async.
- Build the rich-text editor (decision 9) in steps:
  1. The text-field core, with its browser tests.
  2. Formatting and markdown.
  3. Mentions through `Users.search`.
  4. The `/` menu and blocks.
  5. Block drag.
  6. Yjs collaboration.
  Each step lands only when its browser tests pass on desktop and phone.
- The other mid-level parts listed above.
- Bump the Sparrow kit with each phase. Rookery can move place by place.

**5. Crow's UI package, then archive Nocturne**
- On Crow's new empty branch (`next`):
  - a minimal workspace
  - a UI package on the Sparrow kit, with the high-level parts listed above and their playground pages
  - a `crow-ui` skill
- Once nothing of Nocturne is left unported or deliberately dropped, archive Nocturne.
- Crow's features are planned separately, later.

**6. The console as the main shell**

Most systems will keep the default console as their main shell, so it has to work as one, not just look like Nocturne's.
- Real navigation, on the phase 3 nav model:
  - the shell draws the trail, groups and history
  - modules drill with scopes and `enters`
  - no module draws its own back button, page title or view menu inside the page
  - Rookery's places move onto it
- Custom context menus everywhere, as Nocturne did:
  - right-click and long-press on rows, items, tiles and nav entries open the kit menu
  - the browser's menu only shows in text fields and on selected text, and even there a kit menu offers cut, copy and paste
- Better list views:
  - rows with a leading mark, title, meta and trailing state
  - hover and selection states
  - keyboard movement
  - empty and loading states
  - one layout used by every list in the shells and modules
- Layout of the page area:
  - content uses the width it is given, within a readable maximum
  - page headers and toolbars line up with the shell's own header
  - dropdowns never cover the control that opened them
- A design review of the console against Nocturne at desktop and phone width, in both themes. Every finding gets fixed or noted.

Phases 1 and 2 can run in parallel sessions, split by file area. Phase 3 depends on 1. Phase 4 follows each kit release.

## Playground

A page that shows every part, each alone and in context, so you can check how a part looks and behaves before using it.

- **Where:**
  - It's built into the web client as `/playground`, served by the Go webclient and webdev.
  - It's also started standalone with `npm run playground` in `client/`: a static server with hot rebuild and no hub needed.
  - The desktop app can open it from its settings page.
- **What it shows:**
  - A page per part:
    - its states and sizes
    - controlled and uncontrolled use
    - keyboard behaviour
    - the props table, generated from `kit/types.ts`
  - The same in both themes and at phone width, with live token overrides (accent, radius, density) to show the styling is customizable.
- **In context:** an in-memory fake hub with sample places, records, scopes and panels. It runs in both shells, so drills, trails, groups, history, the command palette and panels can be tried together.
- **Tests:** a test fails when an exported part has no playground page, like Nocturne's demo-coverage test.
- **Modules:** a hub module can register its own playground pages through the part registry. Rookery uses this for its mid-level parts.

## Skills

Install into both `sparrow/.claude/skills` and `rookery/.claude/skills`:

- **`ui-sdk`**: the skill that ships in `@ui-sdk/core/skills/ui-sdk`. Link it from `client/node_modules` so it tracks the installed version, or copy it with the version noted. Its docs index is `node_modules/@ui-sdk/solid/docs/llms.txt`.
- **`sparrow-ui`** (new): adapted from Nocturne's `skills/nocturne` and its `design-rules.md`. It covers:
  - the part registry and `uiFor`
  - which part to use for each thing a view shows
  - the nav model (places, records, views, panels, `extends`)
  - tokens and the lint
  - the design rules: labels hold the meaning, a selection is a fill, no hand-drawn icons, IconButton needs a label
  - Solid 2 notes: `cell`, the deferred flush, async memos
  - testing
- Rookery keeps `install-rookery` and gets a `rookery-ui` section for its mid-level parts. Crow's new skill points at both, plus its own feature parts.

## Answered

1. **Look:** keep Sparrow's look and make it more customizable through tokens and themes.
2. **Rich-text editor:** Rookery, as a mid-level part that Crow and other consumers need. It's a text field first, with optional Notion-like features, and rebuilt rather than ported (decision 9). Code editing stays in Crow.
3. **Light theme:** ships as a token set, to show the styling can be overridden. Dark stays the default.
4. **Nocturne:** archived after the port.
5. **Kanban, the widget board and similar specialised views:** Crow.
