# Crow UI (host API, sparrow.ui v1)

> The names, types and props a web module uses to draw in Crow: parts, fields, navigation and tokens. What Crow does with them, how the shells, lists, menus, keys, arrangement and widgets behave, is [Crow's spec](https://github.com/aiviarium/specs/blob/main/crow/spec) ([principles](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md), [navigation](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation), [customisation](https://github.com/aiviarium/specs/blob/main/crow/spec/customisation), [widgets](https://github.com/aiviarium/specs/blob/main/crow/spec/widgets)); this file doesn't repeat it. The types in `packages/kit/src` are the reference for every name here; where this file and the code disagree, check which is right and fix the other.

Part names keep the `sparrow.*@1` prefix, classes `sp-*` and tokens `--sp-*`. Only two things here reach the wire: the `ui.*` schema annotations (section 4.3) and the top-level annotation `web.ui.shell` (section 6). Everything else is the client's host API: it is versioned with `hostApi` (Sparrow's web profile), and adding to it is a minor version.

## 1. Runtime

- The client ships React 19 (`react`, `react-dom`, `react-dom/client`) and the headless libraries the kit draws on: Base UI (`@base-ui/react` and its subpaths), `cmdk` and `react-resizable-panels`. It serves them under their package names through the page's import map, and React as `host.shared.react`, `host.shared.reactDom` and `host.shared.reactDomClient`. Modules MUST NOT bundle their own copies (core section 9.4).
- Modules compile their JSX with the automatic runtime (`jsx: "react-jsx"`, `jsxImportSource: "react"`) and import React by its bare package names.
- The headless libraries are not part of this contract yet: modules may use them, but a later client may move one to another major version without a `hostApi` major. Parts (section 2) are the stable surface.
- The contract is `@crow/kit`, which Crow's page serves at `/lib/crow/kit/` (`packages/web/lib.mjs`). The page also maps the name modules built for Sparrow's client imported, `@aiviarium/sparrow-client/ui`, to the stock shell's entry (`@crow/shell`), which carries the whole kit. A module gets its handle with `uiFor(host)`, which ties everything it registers to `host.onDispose`.

## 2. Parts

A part is a named React component with an inline default. Whoever draws it names it; whoever owns the screen may replace it.

```tsx
const NoteCard = ui.part<NoteCardProps>("acme.notes.card@1", (p) => <div class="sp-card">{p.note.title}</div>);
<NoteCard note={n} onOpen={() => open(n.id)} />

const undo = ui.override<NoteCardProps>("acme.notes.card@1", (p, Next) =>
  p.note.pinned ? <PinnedTile note={p.note} /> : <Next {...p} />);
```

### 2.1 Names

- A part name is `<namespace>.<local>@<major>`: the namespace and local name follow the facet name grammar `[a-z0-9-]+(\.[a-z0-9-]+)*` and `major` is a decimal integer from 1 without leading zeros, for example `acme.notes.card@1`.
- The major is the major version of the part's props. A change that is not backwards compatible for callers or for overrides makes a new name, `@2`. The old name keeps working for as long as its owner draws it.
- `sparrow.*` names are this document's (section 3). Nobody else may define them.

### 2.2 Layers

Each name has a stack of layers of three ranks, resolved as the spec's [part layers](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md) rule says: default, module override and shell override.

- `ui.part(name, Default)` adds a default layer and returns the part's component. `ui.part(name)` returns the component without adding a layer: it draws whatever is registered under the name, and nothing while nothing is (the "use it if it is there" case).
- `ui.override(name, Impl)` adds a module or shell layer, as the caller's rank (section 2.3) says, and returns a function that removes it. `Impl` is called as `Impl(props, Next)`, `Next` drawing the next layer down.
- `ui.has(name)` reports whether any layer is registered. `ui.overrides()` lists all layers, with name, rank and owner, for debugging.
- Layers a module added are removed when the module is disposed.

### 2.3 Ownership

- A module's **namespace** is the name of the facet that ships it, without the `<peer-id>/` prefix a hub may add (core section 10.8). A module may add defaults and module overrides only to names in its namespace: names that start with the namespace followed by a dot.
- The **shell** may override any name. The shell is the client's own code, and the module whose id the top-level annotation `web.ui.shell` names (section 6).
- The shell may **grant** a module more namespaces, as name prefixes (`acme.` covers every name that starts with `acme.`), or every name (`*`). A granted module still adds module-rank layers, so the shell's own layers stay on top.
- A call outside these rules fails with an error and changes nothing.

## 3. The kit

The kit is the set of `sparrow.*@1` parts. The client registers a default for every one of them (its fallback), so every name in the list always draws. A shell restyles the client by overriding them. Props marked `?` are optional; `children` is any React node.

The client's defaults mark their root element with `data-part`, the part's local name (`button`, `table`, `dialog`), and carry their state in attributes: `data-variant`, `data-size` and `data-tone` from the props, and `data-busy`, `data-selected`, `data-invalid` and the like while they hold, beside Base UI's own state attributes (`data-open`, `data-highlighted`, `data-checked` and the like). A theme styles a part through these and the tokens of section 7 instead of overriding it. Neither the attributes nor the classes are part of this contract; a shell that overrides a part draws what it likes.

The parts and their props are `KitParts` in `packages/kit/src/types.ts`, each prop with a doc comment; the playground shows them per part. Controls are controlled: they show `value` and call `onChange`. `label` names a control that has no visible label; inside `sparrow.field@1` the field's label names it.

**Highlighting.** `highlight(code, language?)` splits source text into lines of `{ text, kind? }` tokens (`CodeToken`), where `kind` (`TokenKind`) is `k` keyword, `s` string, `f` function, `t` type, `n` number, `c` comment or `p` punctuation; `sparrow.code-block@1` colours them with the `--sp-syn-*` tokens as `sp-syn-<kind>`. It knows the languages listed for the code block and their aliases (tsx, jsx, yml, jsonc and the like); anything else is one plain token per line. `knownLanguage(language)` says whether it colours a language. A module that draws code itself, such as an editor, uses these rather than a tokenizer of its own.

### 3.1 Table

```ts
type Column<R> = {
  key: string; title: string; spec?: FieldSpec; value?: (row: R) => unknown; render?: (row: R) => JSX.Element;
  sortable?: boolean; sortValue?: (row: R) => unknown; compare?: (a: R, b: R) => number;
  align?: "start" | "end"; width?: string; resizable?: boolean; minWidth?: number;
  list?: "title" | "meta" | "end" | "lead" | "hide";
}
type ListError = { title: JSX.Element; detail?: JSX.Element; retry?: () => void }
```

Props: `rows: R[]`, `key: (row) => string`, `columns: Column<R>[]`, `onOpen?(row)`, `menu?(row): MenuItem[]`, `selected?: string[]`, `onSelect?(keys: string[])`, `sort?: { key, dir: "asc" | "desc" }`, `onSort?(sort | undefined)`, `sortable?` (default true), `persist?: string`, `resizable?` (default true), `onReorder?(keys: string[])`, `empty?`, `loading?`, `error?: ListError`, `label?`, `search?: { value, onChange, placeholder? }`, `tools?` (beside the search: filters, buttons), `note?`, `group?(row): string`, `dim?(row): boolean`, `head?` (false hides the column titles), `virtual?`, `height?`, `phone?: "list" | "table"`.

- A cell draws `render(row)` if given, else `value(row)` (default `row[key]`) through `sparrow.value@1` when the column has a `spec`, else as text.
- Rows are keyed: an update to a row with the same key redraws that row in place. Without `onSort` the table sorts the rows itself (section 3.5); with it, the module sorts them (on the server, say) and the table draws them in the order given.
- Any column sorts that says what by (`compare`, `sortValue`, `value` or `spec`) or draws its plain value (no `render`); `sortable` on the column decides when it is set, and `sortable: false` on the table turns the default off. Pressing a column title cycles ascending, descending and unsorted; unsorted passes `undefined` to `onSort`. The sorted column's title carries `aria-sort`.
- With `onReorder`, each row has a handle while no sort is active: dragging it, or the arrow keys while it has focus, moves the row, and `onReorder` gets every key in the new order. The table does not reorder on its own; the module applies the order to `rows`.
- With `label`, `search`, `tools` or `note` the table has a head: the search, then the tools, then the note, and the table names itself after `label`. The search only reports what is typed; the module filters `rows`.
- `group(row)` puts a heading row before each run of rows with the same group, in the rows' order; reordering is off while it is set. `dim(row)` greys a row out.
- The row menu is also the row's context menu (section 3.4): a right-click or a long press on the row opens it by the pointer, and Shift+F10 or the menu key on anything focused in the row opens it under that. On a phone, in the list layout, the same.
- The column titles stick to the top of whatever scrolls the table. With `height` the table scrolls in a box of its own that tall; without it, it scrolls with the page. Past 100 rows (or with `virtual`; `virtual: false` keeps every row) only the rows in view are drawn (section 3.5).
- A column's edge can be dragged, or focused and moved with the arrow keys (Shift for bigger steps), to resize it (section 3.5). A double click or Enter on an edge puts the widths back.
- `persist` names the view the table is in ("rookery.machines"): its sort and column widths are kept across reloads (section 3.5).
- `loading`, `error` and `empty` are drawn in place of the rows (section 3.5).
- On a phone, and in a box too narrow for its columns (a side bar, a panel, a narrow editor group: under 140px a column, 360px at least), the table is drawn in the kit's list layout (section 3.5), its sort in a menu over the list; in a narrow box the list is flush with it, without a border of its own. `phone: "table"` keeps the table, scrolling sideways.
- A table is a box of its own, with a border and rounded corners like a list's, never rows standing free on the page. A card or a scroll box around it draws that box instead, and a page that is one table fills its editor group edge to edge.
- The row of column titles is held at the top only in a table with a `height`, which scrolls in its own box; elsewhere it scrolls away with the rows, so it never floats over them.
- `keyedRows(key)` gives a reactive list with `upsert(row)`, `remove(key)` and `reset(rows)`, for tables fed by a stream.

### 3.2 Toasts, confirm and prompt

`ui.toast({ title, description?, tone?, duration?, action?: { label, run } })` queues a toast and returns its id; `ui.dismiss(id)` removes it. `duration` is in milliseconds, and `0` keeps it until it is closed. `ui.confirm(opts): Promise<boolean>` and `ui.prompt(opts): Promise<value | undefined>` draw `sparrow.confirm@1` and `sparrow.prompt@1` in the client's overlay outlet, which whatever owns the screen mounts once (`<Outlet />`). Their timing and dismissal are the spec's [toasts and confirmations](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md).

### 3.3 Flows

A **flow** is a task done in steps that takes the whole window while it lasts, the way the hub's sign-in does: making something, connecting something. `sparrow.flow@1` draws the frame: the flow's `title` in a bar with Back (when `onBack` is given) and a close button (`closeLabel`, default Cancel), the `steps` with the current `step` marked, and one centred column with the step's `heading`, `description`, content and `footer` buttons; `size: "full"` makes that column fill the window below the bar, for content that is a surface of its own, such as a remote desktop. Esc leaves it through `onClose`, unless something inside the flow handled the key. The module keeps the state and decides what each step shows; a shell that wants flows elsewhere, such as in a side sheet, overrides the part.

### 3.4 Context menus

An item's actions are declared once and show both behind its menu button and as its context menu ([single action declaration](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md), [browser context menu suppressed](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md)).

- A part's `menu` prop is both: `sparrow.table@1`'s `menu(row)`, `sparrow.list-row@1`'s and so `sparrow.rows@1`'s `menu`, `sparrow.tabs@1`'s `menu(tab)`, `sparrow.tree@1`'s `menu(node)`, and the `menu` of a navigation entry or item (section 5.12). A module that hands its actions to these parts writes nothing more.
- `itemMenu(items, { label? })` gives any element the same, as a ref: `<div ref={itemMenu(() => actionsFor(x))}>`. `items` is a list or a function read when the menu opens (it gets the element the menu was opened on); an empty list opens nothing and lets an item around it answer. `<WithMenu items label?>` wraps content in an element that takes no room (`display: contents`) and does the same.
- `openMenu(at, items, { label?, back? })` opens the same menu from code, at a point or under an element; `closeMenu()` closes it.
- `<PointMenu at onClose label?>` is the controlled form, for a surface that keeps its own menu, such as an editor: `at` is `{ x, y, items, back? }` or nothing.
- Entries are `MenuItem`s, drawn as in `sparrow.menu@1`. `submenu(label, items)` makes an entry that opens a submenu; `checked` marks a choice that holds now.
- `bindContextMenus()` makes the page a shell's (both shells and the playground call it) and returns the disposer; items' menus work without it.
- A host that can check words registers a `SpellChecker` (`misspelled`, `suggest`, `add`) with `setSpellChecker()`, and the text menu of an editable field offers corrections. The desktop app registers its browser engine's (`packages/shell/src/desktop-spelling.ts`), with its choices under `client.crow.spelling`.
- An element with `data-browser-menu` keeps the browser's menu, for a module's canvas or frame that needs it.
- **Claiming it.** The kit listens on `window` in the bubble phase and leaves alone a `contextmenu` (or key) event whose `defaultPrevented` is set. An editor or view that wants its own menu, or the browser's, calls `preventDefault()` in its own handler, which runs first.

### 3.5 Lists and tables

Lists and tables are one system ([lists and tables unified](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md)): `sparrow.table@1`, its list layout on a phone, `sparrow.rows@1` with `sparrow.list-row@1`, and the immersive shell's collections share one rows model, one list layout, one set of keys and one selection, the same virtual window and the same states. `sparrow.tree@1` and `sparrow.log-viewer@1` share the window.

- **Rows** have a stable key (`key(row)` for a table, `id` for rows), in the order the module gives. Selection is a list of keys owned by the module (`selected` and `onSelect`).
- **The list layout** draws each row as its leading mark (`icon`, `avatar` or `lead`; in a table, a `list: "lead"` column), its title over its meta line, and its trailing state (`end`; a table's `list: "end"` column), then the menu. A table drawn as a list puts each column in its `list` slot; `list: "hide"` leaves one out.
- **Virtual rows** start past 100 rows (100 open nodes in a tree, 300 lines in a log that does not wrap); `virtual: true` or `false` decides instead. Without `height` a list scrolls with whatever scrolls it.
- **Kept per view.** `persist: "<id>"` keeps a table's sort and column widths across reloads, under `sparrow.ui.list.<id>` in the nav store. `nav.listPrefs(id)` reads them and `nav.setListPrefs(id, prefs)` merges into them, for a module that sorts on the server (`onSort`). The id is the view's, in the module's namespace ("rookery.machines"); two tables on one view take two ids. A controlled `sort` wins over the kept one.
- **States**: `loading`, `error: ListError` and `empty` (an `Empty` with a title and the action that starts the list) are drawn in place of the rows.
- **Arranging.** A tree takes `arranging`, `onMove` and `canMove`, with `treeDropAt` and `treeNudge` to work out the new parent and neighbours; `sparrow.board@1` takes the same three, with `boardDropAt` and `boardNudge`.
- The model is in `kit/lists.ts` and `kit/virtual.ts` as pure functions, exported for a module that draws a list of its own: `sortRows`, `compareValues`, `nextSort`, `canSort`, `selectRows`, `gestureOf`, `allState`, `moveIndex`, `typeahead`, `resizeWidth`, `listSlots`, `offsetsOf`, `windowAt`, `indexAt`, `revealDelta`, and `rowKeys`, the controller the kit's lists use.

### 3.6 Record head actions

A record's head, a section's end and a table row show their actions with `sparrow.actions@1`: the one or two done most as buttons, the rest in its "more" menu, destructive ones last. The same items are the record's context menu (section 3.4) and its actions in the palette.

### 3.7 A page's head

A page that keeps state of its own (a folder, view settings, an open file) can't hand its controls over as a node's `actions`. It draws them in `PageHead` instead, and the shell decides where they go: the pane head of a side bar (section 6), the end of the focused editor group's tab bar, the immersive bar. Outside a shell, or where the shell gives the page no head (a group not focused), they are drawn in place or not at all.

```tsx
<PageHead title={<RootPicker />} actions={[
  { label: "Upload", icon: "upload", primary: true, run: upload },
  { label: "Refresh", icon: "refresh", primary: true, run: refresh },
  { label: "Hidden files", icon: shown ? "check" : undefined, group: "show", run: toggle },
]} />
```

- `title` takes the place of the page's name: a short switcher or picker, never a path bar or a sentence.
- `actions` are `ActionItem`s, drawn by `HeadActions`: the one or two `primary` ones as icons while there is room, everything else in the head's "more" menu, which a side bar shares with its own view options. View settings are menu items with a check on the ones on, as `queryMenu` draws a collection's.
- `search` is the page's own filter (`{ value, onChange, placeholder }`, a tree filtered by name): a pane puts it behind its search icon and Ctrl+F and draws it on the row under its line; immersive draws it on the line under the title; elsewhere it is a search field in the head.
- `tools` are controls of the page's own that are not actions (a switch between views, a filter): `{ id, node, place? }`, placed by the shell as `place` asks.
- `children` are for what is not an action (a badge for unsaved changes, the Save button of an editor); they stay on the line. Keep them few.

**Placement.** An action (any `MenuItem` among actions: a page's, a node's, a collection's) and a tool may say where it would like to go with `place` (`Placement`). It is a wish, which each shell honours as far as its layout allows:

```tsx
tools={[{ id: "level", node: <Segmented … />, place: { layout: "row", anchor: "start", minWidth: 230 } }]}
actions={[{ label: "Invite", icon: "user-plus", primary: true, place: { priority: 1 }, run: invite }]}
```

- `order`: its place along the line, the row or the menu, lowest first (default 0; equal ones keep the order given).
- `priority`: which keeps a place on the line when it runs short; the highest stays longest (default 0). Among primary actions it picks the ones that stay buttons.
- `anchor`: `start` follows the title (or starts the row), `end` (default) sits with the pane's own buttons. A line with one end (a tab bar) puts both there.
- `layout`: `inline` (default) fits a line (an icon, a short button) and goes into the "more" menu (an action) or to the row (a tool) when it doesn't fit; `row` wants width (a search field, filters, a switch): immersive always puts it on the line under the title, and a compact head keeps it on its line while it fits and moves it to the row rather than the menu when it doesn't.
- `minWidth`: what it needs to be usable, in px; a line with less room left moves it to the row.

`placeHead(entries, room)` makes the decision (pure, tested); `useHeadLayout` measures a head's line and its tools for it, and `HeadRow` draws the row a compact head attaches under its line: what it shows (a search and its filters) first, then what didn't fit from the start, and what keeps to the end at its end. It stays put while what is under it scrolls. A shell that places tools takes them with the `place` slot as elements and puts each with `ToolHost`, so a tool keeps the page's React context wherever it lands.

## 4. Fields

### 4.1 FieldSpec

A **FieldSpec** describes one value for display and editing:

```ts
type FieldSpec = {
  key: string; kind: string; title?: string; help?: string; placeholder?: string;
  required?: boolean; readOnly?: boolean; min?: number; max?: number; step?: number; maxLength?: number;
  unit?: string; mono?: boolean; format?: string;
  options?: { value: string; label?: string; tone?: Tone }[]; segmented?: boolean; slider?: boolean;
  stored?: boolean;  // a secret that is already set: its control shows that instead of a value
  group?: string;    // the heading a form draws it under
  default?: unknown  // what a form starts it at when it has no value
}
```

### 4.2 Kinds

Each kind is a part `sparrow.field.<kind>@1` with props `{ id, spec, value, onChange(value), invalid? }`. The fallback draws these kinds:

| Kind | Value | Control |
|---|---|---|
| `text` | string | one line; `mono` uses a monospace font |
| `longtext` | string | several lines |
| `number` | number | a number field; `slider` draws a slider between `min` and `max` |
| `bytes` | number of bytes | a number typed in MiB, GiB or TiB, with the unit beside it |
| `boolean` | boolean | a switch |
| `enum` | string | a select drawn by the kit, with "None" (or the `placeholder`) first unless `required`; `segmented` draws a segmented control |
| `secret` | string | a password input; `stored` shows that a value is set |
| `date` | string `YYYY-MM-DD` | a date picker |
| `datetime` | Date | a date picker and a time input, in local time |
| `tags` | string[] | a tag input; `options` are offered as suggestions |
| `json` | any | JSON text, checked as it is typed |
| `richtext` | string | several lines that grow as they fill; plain text for now, formatting may come later |
| `currency` | number, in the currency's major unit | a number field with `unit` (an ISO 4217 code, "EUR") beside it, `step` 0.01 unless given; shown in the reader's currency format |
| `ref` | string, the id of a thing | a combobox of `options` that also takes any id, or a text field when there are none; `format` names the kind of thing |
| `blob` | Uint8Array | a file picked or dropped, shown as its size and first bytes; `maxLength` is the most bytes |
| `vector` | number[] | numbers typed with commas or spaces between them, with the count beside them; `maxLength` is the count it must have |

A kind that has no part draws as `json`, or as `text` when the value is a string. A shell may add kinds by overriding `sparrow.field.<kind>@1` for new kinds.

### 4.3 From the schema

`fieldsFor(facet, type)` turns a struct type into FieldSpecs, one per field that is not removed, in tag order; a field marked deprecated is read-only. A field annotated `ui.hidden` is left out.

| Schema type | Kind |
|---|---|
| `bool` | `boolean` |
| `int`, `uint` | `number`, `step` 1 |
| `float32`, `float64` | `number` |
| `string` | `text` (`longtext` with `ui.multiline`, `secret` with `ui.secret`) |
| `timestamp` | `datetime` |
| `uuid` | `text`, `mono` |
| `bytes` | `blob` |
| `[0, float32]`, `[0, float64]` | `vector` |
| enum | `enum`, its values as options |
| `[0, string]` | `tags` |
| anything else | `json` |

An optional field (`[2, T]` or the optional flag) is not required; every other field is, except a `bool`. The values a form produces are the codec's JS representation (`packages/sparrow/src/value.ts`), so `Codec.encode` takes them as they are.

These field annotations refine the result; a value of the wrong type is ignored:

| Annotation | Value | Sets |
|---|---|---|
| `ui.label` | text | `title` (default: the field name, split into words) |
| `ui.help` | text | `help` |
| `ui.placeholder` | text | `placeholder` |
| `ui.kind` | text | `kind`, overriding the table above |
| `ui.multiline` | bool | `kind: "longtext"` |
| `ui.secret` | bool | `kind: "secret"` |
| `ui.maxLength` | uint | `maxLength` |
| `ui.min`, `ui.max`, `ui.step` | number | `min`, `max`, `step` |
| `ui.unit` | text | `unit` |
| `ui.mono` | bool | `mono` |
| `ui.format` | text | `format` |
| `ui.readOnly` | bool | `readOnly` |
| `ui.hidden` | bool | leaves the field out |
| `ui.group` | text | `group` |
| `ui.default` | any | `default`; a secret with a default is not required |
| `ui.choices` | list of text | `kind: "enum"`, the list as its options |

`fieldsFor(facet, type, { prefix })` also reads an annotation named `<prefix>x` as `ui.x` when `ui.x` is not set, for a kit that names its annotations its own way (Rookery's `rookery.ui.`).

On an enum value's sigil, `ui.label` sets the option's label and `ui.tone` its tone. On a type, service or method, `ui.label` and `ui.icon` name it for display.

### 4.4 Form

`sparrow.form@1` takes `fields: FieldSpec[]`, `value?`, `onSubmit?(value): void | Promise<void>`, `submit?` (button label), `problems?: Record<key, string>`, `onChange?(value)`, `actions?` (more buttons beside the submit one) and `empty?` (shown when there are no fields).

- It draws each field through `sparrow.field@1` around `sparrow.field.<kind>@1`: ungrouped fields first, then each `group` under its heading, in the order its first field comes.
- A field starts at `value[key]`, else at its `default`.
- Without `onSubmit` it has no submit button, for a page that saves more than one form at once.
- Before `onSubmit`, it checks each field with `validate(fields, value)`: `required`, `min`/`max`, `maxLength` and JSON syntax. It shows each problem under its field, and does not submit while there are any.
- While `onSubmit` runs, the submit button is busy. When it throws, the error's message is shown above the button, and `problems` passed in are shown per field.

`sparrow.schema-form@1` is a form from a struct type: `facet`, `type`, `prefix?` (as for `fieldsFor`), `choices?: Record<key, string[]>` (lists fetched once the form is open, which make those fields enums), and Form's `value?`, `onChange?`, `onSubmit?`, `submit?`, `problems?` and `actions?`. What it hands `onChange` and `onSubmit` is the struct's value (`structValue`): blank fields that are not required are left out, a blank boolean is false, and a blank required text is `""`. `problemsAt(problems, prefix)` turns Sparrow problems, whose paths name fields, into `problems` by key.

## 5. Navigation

The contract describes **where the person is and what can be reached**, never how it looks: one typed tree of navigation **nodes** (pages, sections, subjects, collections and working sets). A module contributes nodes (section 5.2) and moves with `nav` (section 5.5); it draws only the content of a page, a panel or a layer, never navigation chrome ([modules declare data](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md), [no navigation chrome](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md)). The shells draw the tree through the navigation parts (section 5.12). `Tabs` and `Segmented` stay for content that does not change the location: sections of one form, the modes of one view.

### 5.1 Refs and locations

- A **ref** points at a thing: `{ kind, id, label?, params? }`. `kind` is a dotted name in its module's namespace, such as `acme.notes.note`. `params` is a flat map of strings. Refs MUST stay serializable, so a shell can keep them across reloads or put them in a URL.
- A **location** is a stack of **segments** `{ node, ref?, page?, q? }`. The first segment names a top-level node. A segment with a `ref` is a thing opened from the collection `node` (or from a node that opened it with `nav.open`). `page` is the child shown of a subject or a thing (section 5.6), `q` the query of the collection shown (section 5.3). The segments before the last are its **scope**.
- Besides the stack there is at most one **side** segment, a thing shown next to the current one, such as an inspector.

### 5.2 Nodes

Modules contribute nodes with `ui.node(node)`, which returns a disposer; all are disposed with the module. Ids are in the module's namespace (section 2.3). Every node has:

- `id`, `label`, `icon?`, `order?` (among its siblings, then by label);
- `in?`: the node it is a child of, by id, or a root slot: `"apps"` (the default, the things the hub offers) or `"manage"` (the hub's own screens and what manages it). A node whose parent is not there (a module extends a screen this shell does not have) is listed under `"manage"`.
- `for?`: a ref kind instead of `in`. The node is then a child of every thing of that kind, and gets the thing as `target`: a host's Logs page, a host's Jobs collection.
- `group?`: a heading among its siblings. Siblings with the same `group` are listed together under it, where the first of them comes; it is shorthand for a section of that label (`id` `group:<label>`).
- `purpose?`: what the node is to the scope it is in, so every layout places it without guessing from its kind or group. `"home"` is the scope's landing page (an overview); `"browse"` is its content, the lists and pages the person works in and moves through (sessions, files, agents, changes); `"operate"` is running and watching what is in it (services, units, logs, jobs); `"configure"` is setting it up (profile, access, settings). A subject or thing with a child to `browse` is a **workspace** (section 5.6). Unset counts as `"operate"` inside a workspace and means nothing elsewhere. At the root, `"configure"` marks a place of the app itself rather than of any scope (the hub's Settings): a layout with scopes opens it over the one the person is in, without leaving it (the workbench draws Settings as a window, section 6). `group` stays the heading; the immersive layout keeps drawing groups and ignores the purpose.
- `when?(): boolean`: listed only while true (what the person may use).
- `keywords?: string[]`: more words a search finds the node by, for a page that holds settings ("theme", "accent"): the palette's Go to and a side bar's search match them as they match the label.
- `badge?(): number | { tone, label }`: a count above zero, or a state that marks something unusual (a failed job, an agent waiting on you). Nothing else. The workbench draws it on the activity bar's icon too: a view's icon shows its entries' badges as one (`combineBadges`: a warning or failing state, else the counts added up, else another state). The shell reads it when it redraws, so a module calls `nav.refresh()` when it changes.
- `opens?: "tab" | "keep" | "split"`: where it opens in a layout with editor groups when picked from a side. `"tab"` (the default) is the focused group's tab shown, a preview the next place replaces; `"keep"` is a tab of its own; `"split"` is a group of its own at that side's edge of the editors (a remote desktop beside what is being worked on), which the next such place from that side reuses. A person may pick another of `opensAs?` (default all three for a place; section 5.13).
- `fits?: string[]`, `fixed?: boolean`: how a person's arrangement may place it (section 5.13): the tags a section or subject's `accepts?: string[]` matches (default its kind), and whether it stays where the module put it.

The kinds:

- **page** `{ kind: "page", render: Component<{ target? }>, fill?, covers?, actions?(target?): MenuItem[], layer?: Component<{ target? }> }`: one destination. `render` draws it; a page `for` a kind always gets the thing as `target` (its `render` may require it, and the types say so), a page in the tree gets none. A node is either `in` a node or `for` a kind, not both. `fill` marks a page that is one big surface, a desktop, a terminal, an editor or a chat: the workbench draws it to the edges of its editor group, without the page margins, and immersive gives it the stage's height, with a rail beside it or not, so what sits at its foot (a composer) stays on the screen. `covers` names the panels whose content it already is (section 5.9). `actions` are what can be done here, drawn by the shell (in the workbench's tab bar, at the end of the immersive bar) and in the palette. `layer` is drawn while the page is shown, by every renderer: the dialogs its actions open live there. A page `for` a kind gets its thing in `actions(target)` and as the `layer`'s `target`, so a thing's page declares its actions like any other (a host's "New service"), never as buttons it draws.
- **section** `{ kind: "section", fold?: "never" | "open" | "closed" }`: a static heading over its children (`in` set to its id, or `group` set to its label). `fold` says whether the person can fold it and how it starts; default `"open"`. A section is never a destination.
- **subject** `{ kind: "subject", actions?, layer? }`: somewhere the person goes into, with pages of its own: the hub's Settings, a module's area with several pages. Its children are the nodes `in` it. Opening it shows its first page; while inside, the navigation shows its children (section 5.6).
- **collection** (section 5.3): a list of things from data, with its query and actions.
- **set** `{ kind: "set", items(): Item[], active(): string | undefined, open(item), ops?: { close?(item), reorder?(ids) } }`: the **working set**, the things open right now in a subject: files and terminals in a workbench, the chats on a board. A shell may draw it as tabs or a dock; those are navigation, not tabs a page drew. Items carry `dirty` and `status`.

**A thing** opened from a collection is a subject of its own when its kind has more than one child (the pages, collections and sets `for` it): the navigation then shows them (section 5.6). A thing whose kind has one page shows that page, and the navigation stays where it was, with the item marked.

The client registers its own screens as nodes ([nodes](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/nodes.heron.md)): **Home** (`hub.home`, a page `in: "manage"` with `purpose: "home"`), the dashboard widget area of section 5.14; **Mesh** (`nodes`), the root section that modules add their places for machines and networks to with `in: "nodes"`; and **Settings** (`settings`, a subject `in: "manage"` with `purpose: "configure"`). A module adds its settings pages and collections with `in: "settings"` and `group: "Hub"`, each naming what it holds in `keywords`; the hub's details are the About page (`order: 90`). A page with `order` below 0 would come before Appearance, and Settings would then open on it. A module that wants to be on Home contributes a widget, never an overview page.

### 5.3 Collections

A **collection** is a set of things the person finds, filters and acts on: hosts, machines, jobs, chats, open files, a project tree. It is the one data container: listed inline in the navigation, or as the body of its own page, the same declaration drawn by the shell.

```ts
type Collection = NodeBase & {
  kind: "collection"
  noun: string                                  // "machine": "New machine", "3 machines", "Switch machine"
  show: "inline" | "own"
  shows?: ("inline" | "own")[]                // the forms a person may switch it between (section 5.13)
  items: (q: Query, target?: Ref) => Item[]     // tracked; with `remote`, already filtered and sorted for q
  remote?: boolean
  search?: { placeholder?: string } | true
  filters?: Filter[]
  sort?: SortKey[]
  groupBy?: Grouping[]
  layout?: "list" | "table" | "tiles" | "board"
  forms?: ("list" | "table" | "tiles" | "board")[] // the forms a person may pick between on the stage; the first is where it starts
  columns?: Column<Item>[] | ((target?: Ref) => Column<Item>[])  // section 3.1, for the table layout; a function is asked each time it draws, so what a viewer may see can differ (`refresh()` draws it again)
  actions?: (target?) => MenuItem[]             // on the collection: New, Import, Roll out
  bulk?: () => BulkAction[]                     // on a selection
  groupActions?: (g: ItemGroup) => MenuItem[]   // on one dynamic group
  ops?: { create?(target?): void; rename?(it, label): void | Promise<void>; remove?(its): void | (() => void);
          archive?(its, on: boolean): void; pin?(it, on: boolean): void; reorder?(ids: string[]): void;
          move?(it, to: ItemMove): void | Promise<void>; canMove?(it, to: ItemMove): boolean | string }
  limit?: number                                // inline: how many show before "Show N more"; default 8
  beside?: string                               // the panel its items open in, with the item's ref as its target
  page?: Component<{ collection: CollectionState; target?: Ref }>
  layer?: Component<{ target? }>               // for a kind: with its thing
}
type Item = { id: string; label: string; icon?: string; avatar?: { name: string; src?: string }; people?: { name: string; src?: string }[]; meta?: string;
              status?: { tone: Tone; label?: string }; unread?: boolean | number; pinned?: boolean; archived?: boolean;
              dirty?: boolean; ref?: Ref; open?(): void; menu?: MenuItem[];
              fields?: Record<string, string | number | boolean | undefined>; children?: Item[] }
type Query = { text?: string; form?: CollectionForm; folder?: string; facets?: Record<string, string[]>; toggles?: string[];
               sort?: { key: string; dir: "asc" | "desc" } | null; group?: string }
type Filter =
  | { kind: "folder"; id: string; label: string; icon?: string; match?(it: Item): boolean }
  | { kind: "facet"; id: string; label: string; field: string; options?(): { value: string; label: string }[]; multi?: boolean;
      values?(it: Item): readonly string[] }                      // a field with several values: assignees, labels
  | { kind: "toggle"; id: string; label: string; reveals(it: Item): boolean }
type SortKey = { key: string; label: string; compare?(a: Item, b: Item): number }
type Grouping = { id: string; label: string; by(it: Item): string | undefined; order?(a: string, b: string): number;
                 lanes?(q: Query, target?: Ref): { value: string; label: string; color?: string; icon?: string }[] }
type ItemGroup = { id: string; label: string; items: Item[]; value?: string; color?: string; icon?: string }
type ItemMove = { grouping?: string; group?: string; after?: string; before?: string }
type BulkAction = Omit<MenuItem, "run"> & { run(items: Item[]): void }
```

How the shells draw a collection, its query, folders, facets, toggles, groupings, board and its four levels of actions is the spec's [collections](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/collections.heron.md). For the code:

- Items open their `ref`, or run `open` when they have none. `fields` hold what filters, sorting and columns read; `children` make a tree.
- Without `remote` the kit filters, sorts and groups `items` itself; with it, `items(q)` gets the query and returns the rows to show. The query is `q` on the location's segment.
- A grouping with `lanes` names its groups and their order (a workflow's states, with their colours), so its empty groups still show. A collection offers a board with `forms` (`["list", "board"]`); `ops.move` gets the item and where it goes as an `ItemMove`, and `canMove` refuses a place with its reason.
- `ops` are the common item operations, which the kit adds to every item's menu: Rename, Pin, Archive, Remove (with Undo when the collection gives `restore`, else after a confirm), and reordering with `ops.reorder`.
- `show: "own"` collections are drawn by the shell as their page's body, laid out by the layout and place (`formFor`); `layout` is an override first-party collections leave unset. A collection that shows more than its items (a summary over the list) gives `page`, drawn in place of the default body, with the collection's state.


A page that shows something other than a set of things (a desktop, a terminal, a form, a chat transcript) stays a page.

### 5.4 Other contributions

- **panel:** `{ id, label, icon?, side?: "right" | "bottom", render: Component<{ target? }> }`, opened and closed through navigation (section 5.9).
- **command:** `{ id, label, icon?, group?, shortcut?, run(), when?(): boolean }`, actions a shell offers in its palette.
- **status item:** `{ id, align?: "start" | "end", order?, render: Component }`, drawn wherever the shell shows status (the built-in workbench: at the end of its app bar, small; keep it to an icon or a few words).
- **widget:** a small live summary for widget areas (section 5.14), contributed as data with `ui.widget(widget)`: `{ id, label, icon?, description?, forms?, size?, heights?, fits?, needs?, settings?, multiple?, when?, live?, mark?, menu?, expands?, render: Component<{ form, config, context }> }`. The area picks the form.

`ui.renderer()` says how dense pages should draw now, `immersive` or `console` (the workbench layout), and is tracked: in the immersive one a page fills the stage it is given and leaves out the detail the workbench is there for.

### 5.5 Moves

`nav` is the same for every module:

- `nav.go(node)` starts a new location at a top-level node, or at the subject a node is in, showing it.
- `nav.open(ref, { page?, from?, as? })` shows a thing. `from` is the collection or node it is opened from (default: the current segment's). By default it drills in, except that a ref of a kind already on the stack takes that segment's spot: it is a sibling. `as` is `"push"` (always drill in), `"replace"` (swap the last segment) or `"side"`.
- `nav.setPage(id)` shows another child of the current subject or thing; `nav.putPage(n)` the n-th (section 5.6).
- `nav.setQuery(patch)` changes the query of the collection shown, replacing the location rather than adding one.
- `nav.up()`, `nav.upTo(depth)`, `nav.back()`, `nav.forward()`, `nav.jump(index)`, `nav.closeSide()`.
- `nav.openPanel(id, target?)`, `nav.closePanel()`, `nav.drillPanel(ref)`, `nav.panelBack()` (section 5.9).
- **History** keeps one entry per step down the tree. A move to the location shown adds nothing (another page or query of it replaces the entry). A move deeper, or to another top-level node, adds one. A move to a sibling, a parent or elsewhere under the same top-level node replaces the current entry, after dropping the entries before it that are not on the new location's own trail; a parent already in the history becomes the current entry again. So back leads to where the location sits in the tree, not through every sibling passed on the way.
- Reactive reads: `nav.location()`, `nav.current()`, `nav.side()`, `nav.panel()`, `nav.panelTrail()`, `nav.shown()` (what to draw: the page with its target, or the collection), and the models of sections 5.6 to 5.8: `nav.level()`, `nav.workspace()`, `nav.pages()`, `nav.trail()`, `nav.here()`, `nav.stops()`, `nav.panelsFor()`.
- `encodeLocation` and `decodeLocation` turn a location into a string and back, for a shell that wants URLs.

Modules move only through `nav`. They never read or write the page URL or history, and never choose how a move is shown.

### 5.6 Levels

The navigation shows one **level** at a time: the root, or the deepest subject or thing on the stack with more than one child. A subject or thing with one child shows it, and the navigation stays where it was with its entry marked. `nav.level()` gives it:

```ts
type Level = { key: string; depth: number; title?: string; icon?: string;
               up?: { label: string; go(): void };
               switcher?: { noun: string; collection: CollectionState };
               entries: Entry[]; container?: string }
type Entry =
  | { kind: "page" | "subject"; id; label; icon?; badge?; current: boolean; within: boolean; key?: number; open(); menu? }
  | { kind: "section"; id; label?; fold; current: boolean; entries: Entry[] }
  | { kind: "collection"; id; label; icon?; badge?; current: boolean; within: boolean; key?: number; show; open(); state: CollectionState }
  | { kind: "set"; id; label; items: Item[]; active?: string; open(item); ops }
```

- Every entry carries its `slot?: { in, key }`, its place in the person's arrangement (section 5.13), and `container` names what the level's own entries are arranged in.
- `key` changes with the level, so a shell keeps folds and scroll per level. `depth` is the segment the level belongs to, -1 for the root. `title` and `icon` name the subject or thing; `up` leads out of it; `switcher` is the collection a thing was opened from, so the person switches to a sibling and stays on the same page.
- At the root the entries are a section `manage` (the hub's screens and what extends them), then the `apps` slot: the nodes without a group in a section `apps`, then one section per group, `group:<label>`. Inside a subject or thing they are its children, a section per group.
- `current` marks the entry shown, `within` one whose subtree holds it. An inline collection marks the item shown through its state's `current()`.
- Entries carry their node's `purpose`. `nav.workspace()` gives the **workspace** the location is in: the innermost subject or thing on the stack with a child to `browse`, as `{ key, depth, title, icon?, level }`. Its `level` stays what the workspace's own navigation lists while the location goes deeper into it (a service of a host, a folder of its files), and `key` names it for what a layout keeps per workspace. Outside every workspace it is undefined: the hub's own places, lists of things, Settings.
- `nav.pages()` gives the destinations of the level in order (pages, subjects and collections, sections flattened), numbered 1 to 9 as `key`. A shell binds ⌘1 to ⌘9 (Ctrl elsewhere) to them through `nav.putPage(n)`, which returns false when there is no such entry, so the key is left alone; the palette's `:` lists them. Showing another page replaces the current location (section 5.5).
- `nav.pagesOf(kind)` gives the pages and collections modules contribute to every thing of a kind, in order, what the person removed included, without reading any thing. The palette uses it for the things it already knows (the items of the collections it searches and the things on the stack): once something is typed it lists each such thing's pages as "Issues — Launch Pad", under Pages, and opens the one picked under the thing. A thing with a single page is left to its own item.

### 5.7 The trail and the title

A tab or title made from a link that knows only an id (a notification, a pasted address) is named by `ui.refLabel({ id, for: kind, noun?, name?(ref) })`: `name` reads what the module has loaded and answers undefined while it has nothing (the first resolver of a kind with an answer wins; one that throws is skipped), `noun` is what the thing is called until then ("Conversation", "Host"). The module calls `nav.refresh()` when a name arrives, and the tabs, trail and palette take it; `nav.nameOf(ref, fallback?)` gives the same name anywhere else a ref is shown.

`nav.trail()` gives the location as crumbs, `{ depth, label, icon?, current, go?, noun?, siblings? }`: the top-level node, then each subject or thing on the stack, labelled by the collection's item (nested items too), else what the kind's `ui.refLabel` resolver says now, else the ref's `label`, else the kind's `noun`, else its id. The ref keeps the name it had when it was opened, so the item's name wins: a module that renames a thing calls `nav.refresh()` after its collection's `refresh()`, and the trail, the title and every editor tab of it take the new name. `go` (unset on the current crumb) goes up to it. `nav.trail(stack)` gives another place's crumbs, none current, each going to its place: a layout uses it to show the scope the person is in while something else is shown. `siblings` is the state of the collection a thing came from; picking one switches to it, keeping its page when it is the same kind of thing. A page is not a crumb.

`nav.here()` gives `{ title, sub?, icon? }` for the title a shell shows: the page shown, with the subject or thing it is a page of as `sub` when there are several pages. On a phone the trail collapses to a back button and the title.

### 5.8 History stops

Every location in the history is a **stop**. `nav.stops(limit = 10)` gives `{ behind, ahead }`, nearest first, each `{ index, label, icon?, go() }`, for the menus of back and forward buttons. A shell binds ⌘[ and ⌘] (Ctrl elsewhere), Alt+← and Alt+→ outside text, and the mouse's back and forward buttons to `nav.back()` and `nav.forward()`; `bindNavKeys(nav, target?)` binds these and the page keys, and returns the disposer. `nav.save()` gives the last 50 stops as a string and `nav.load(s)` restores them.

### 5.9 Drill panels

A panel can follow links without leaving the location: `nav.openPanel(id, target?)` opens it about a thing, `nav.drillPanel(ref)` moves it on to a linked thing, and `nav.panelBack()` returns. `nav.panelTrail()` is the things it went through and `nav.panelTarget()` the last, which the panel's `render` gets as `target`. A panel's drill is not a history stop, and closing the panel forgets it. `nav.panelsFor()` lists the panels a shell offers beside the current page: all but those the page `covers`. A shell offers them in its palette, and a page or an action opens one; a panel closes with Escape or its close button. No shell draws a rail of panel buttons.

### 5.10 Keys and the Esc stack

Which keys the shells bind, and which stay with a field, is the spec's [keys](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/keys.heron.md). For the code:

- `bindNavKeys(nav, target?)` binds the history and page keys of sections 5.6 and 5.8, and returns the disposer.
- `typingIn(target)` tells a module's own key handler that focus is in a text field, a select or an editable.
- `keyTaken(event)` is true when a shell must leave a key event alone: its `defaultPrevented` is set, it is part of a composition, it started inside a menu or a dialog, or a menu, sheet, modal dialog or flow is open over the page. `bindNavKeys`, both renderers, the Esc stack and the app switcher (Ctrl+.) check it.
- A module's editor or view claims a key by calling `preventDefault()` in its own handler, which runs before the shells' (on `window`, in the bubble phase).
- `escLayer(close)` puts what a shell opens beside the page (a panel, the side segment) on the Esc stack, and returns the function that takes it off.

### 5.11 The hub, its settings and who is signed in

**The hub's name.** A shell shows the hub by name. Without one it says "Sparrow" (or, for a saved remote hub, the name it was saved under). A hub names itself in one of two ways, the first one present winning: a module of one of the hub's own facets (never one whose facet carries a `<peer-id>/` prefix) provides the capability `sparrow.hub.name`, a string, with `host.provide("sparrow.hub.name", name)`, and withdraws it with the disposer; or `Welcome.props.name`, a string. The shell trims the name and shows at most 64 characters of it.

**The app's settings.** A client with settings of its own (the desktop app's sign-in, trusted publishers, display) offers them to modules as the capability `sparrow.app.settings`, so a hub with a settings page of its own can show them there, as a level next to the hub's:

- `list()` gives each setting as `{key, title, description?, category, kind, options?, value, placeholder?, restart?}`. `kind` is `boolean`, `enum` (with `options` of `{value, label}`), `integer` or `text`; `restart` says the change takes effect after the client restarts.
- `set(key, value)` stores one, and rejects with what is wrong with the value.
- `onChange(cb)` calls back after a change and gives a disposer; `file`, when present, is where the client keeps them.

These values stay on the device: a module shows and sets them, and never sends them to the hub. A module that shows them provides `sparrow.app.settings.view`, a function that opens its settings page at that level, and the client's own settings page then points there.

**Who is signed in.** A hub tells a person who it took them to be: its `Welcome.props.principal` is the principal it authenticated, such as `user:3f2a…`. It sends this to people only, never to its nodes. A shell shows the principal, and falls back to what it knows itself (a desktop's local principal) when the hub sends none. A module of one of the hub's own facets may describe the person with the capability `sparrow.hub.user`, `{principal, name?, handle?, avatar?}`, all strings, and withdraw it with the disposer. `avatar` is an `https:`, `data:image/`, `blob:` or same-origin URL. The shell shows the name and avatar in place of the principal. It ignores a description whose `principal` differs from `Welcome.props.principal`, trims `name` and `handle` to 64 characters, and drops any other avatar URL.

The client draws its own screens as React components that load what they show when they mount and again when the shell refreshes, keeping what they showed meanwhile; `renderOverview(el, ctx)` and the other `render*` functions mount one into an element for code that has its own DOM.

**Settings kept for the person.** A module of one of the hub's own facets may offer the capability `sparrow.hub.prefs`, `{has(key), get(key), set(key, value)}`, where the client keeps a person's choices on that hub as plain JSON under keys it picks (the navigation's arrangement under `navigation`, section 5.13, Home's layout under `home`, a project's under `project`). `has` says whether the hub keeps a key there; `get` gives undefined for one never set. Crow's Rookery integration offers it where Rookery keeps clients' values under its generic `client.` prefix, as `client.crow.<key>` at user, space and member scope, and leaves them out of its Settings pages; Rookery declares nothing for Crow. Without it the client keeps them on the device.

### 5.12 The navigation parts

A shell draws navigation only through these parts. Each takes a `form` that says where it is drawn; a custom shell or style overrides them, and branches on `form` where it wants a renderer of its own.

| Part | Props | Draws |
|---|---|---|
| `sparrow.nav-level@1` | `level: Level`, `form: "sidebar" \| "rail" \| "home" \| "drawer"`, `label?`, `scope?`, `arrange?` (section 5.13) | The level: its head (`title`, `up`, `switcher`; left out with `scope: false`, where the shell says where it is itself), then its entries through the parts below. `sidebar`: the workbench side bar's rows under section headings. `rail`: icon tiles at the start edge, each section a box that folds into one tile, the least recently used folding first when they do not all fit (section 7.1). `home`: a shelf of tiles per section, and an inline collection as a shelf of its own under its name, with its latest items up to `limit` and its primary action as the last tile. `drawer`: the sidebar in a sheet on a phone. |
| `sparrow.nav-section@1` | `entry`, `form`, `children` | A section: its heading and, when `fold` allows, its fold. A section holding the entry shown does not fold. |
| `sparrow.nav-entry@1` | `entry` (a page, subject or collection with `show: "own"`), `form` | One destination: a row (with its badge, a chevron when it `drills` into a level of its own, and its `menu` behind a button and as its context menu; in the `sidebar` form there is no chevron: a collection's row folds its items out under it and a subject's its own entries, as a tree), a tile, a rail tile. |
| `sparrow.nav-collection@1` | `entry` (a collection with `show: "inline"`), `form`, `bare?` | The collection in the navigation: its heading with its primary action and the rest in a menu, its search and folders when it has them, its dynamic groups with their actions, its items through `nav-item`, "Show N more" past `limit` (the item shown always shows). `bare`: the whole of a pane that names it and holds its actions itself (a tool in the workbench's right side bar): no heading, every item. `query={false}`: the pane draws the search and folders too (the workbench's pane head), so the collection draws neither. |
| `sparrow.nav-item@1` | `item`, `state`, `form`, `depth?` | One item: its mark (icon, avatar), label, `meta`, `status`, `unread`; selected while shown; its menu (item menu plus `ops`) behind a button and as its context menu; Rename in place. |
| `sparrow.nav-set@1` | `entry` (a set), `form` | The working set: a strip of tabs (`dirty` dot, `status`, a close button, drag to reorder), or a list in a narrow form. |
| `sparrow.collection@1` | `state`, `form: "table" \| "tiles" \| "list" \| "board"` | A collection as a page's body: its query bar, then the items (a `Table` with the collection's `columns`, tiles, or rows), the dynamic groups as headings with their actions, and while items are selected a bar of `bulk` actions. Draws `loading`, `error` and `empty` as section 3.5 says. |
| `sparrow.collection-query@1` | `state`, `form: "bar" \| "compact"` | The query's controls: the search field, the folders with their counts, the facets and toggles behind a Filter menu, the sort and the grouping. |

The trail (`sparrow.trail@1`) and history arrows (`sparrow.history-arrows@1`) are the other two, section 3.

**The workbench**, the desktop layout, draws the history arrows and the way here in its app bar, the search in the middle and its status items at the end. Its side bar is `nav-level` in the `sidebar` form, as a tree under the view's head; a pane head or an editor group's tab bar carries the page's actions and the collection's view options (`queryMenu`), so a collection in the editors draws through `sparrow.collection@1` without its own query bar, as a table unless it picks another form. Home is the dashboard in the editors. There is no button that swaps it for the immersive layout: a phone-sized window is immersive, and a wider one the workbench again (section 6).
How the workbench and the immersive layout arrange these parts is the spec's [shells](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/shells.heron.md) and [tabs](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/tabs.heron.md). Hubs are switched, added, renamed and forgotten only in Settings, under Hubs.

### 5.13 A person's arrangement

What a person may change and how it survives module updates is the spec's [arranging in place](https://github.com/aiviarium/specs/blob/main/crow/spec/customisation/arrange.heron.md) and [persistence](https://github.com/aiviarium/specs/blob/main/crow/spec/customisation/persistence.heron.md). For the code:

- `nav.custom()` gives the arrangement, a `NavCustom` layered over what modules contribute and keyed by node and container ids: order per container (a slot such as `manage` or `apps`, a subject's or section's id, `kind:<kind>` for the pages of every thing of a kind, `root`, `pinned`, and `<container>#<group>`), moved nodes, removed entries and groups, the person's own groups (`<container>#mine:<n>`), pinned places, and each place's `opens` and `show`. `mergeOrder` puts a node it doesn't know yet after the node before it in the module's order.
- A node `fits` tags (default its kind), a section or subject `accepts` tags (default anything of its level), and a `fixed` node stays. `nav.canPlace(id, container)` and `nav.canDrop(drag, target)` answer with a `Verdict` (`placement.ts`) whose words a refused drop shows.
- `nav.customising()` and `nav.setCustomising(on)` turn customise mode on and off. `NavLevel` with `arrange` draws its level for arranging; `nav.candidates` gives what a group's Add offers; `bindArrange(nav)` makes what `slotData` marks draggable while it is on, and `nav.nudge` moves what has focus with Alt and the arrows.
- `keepCustom` keeps the arrangement on the device per hub and through `sparrow.hub.prefs` (section 5.11).

### 5.14 Widgets and widget areas

One widget model serves Home, a project's overview and the side of a chat ([widget definitions and areas](https://github.com/aiviarium/specs/blob/main/crow/spec/widgets/model.heron.md)). `widget-model.ts` holds it as data:

- A **widget** is what a module contributes: its name, icon and `description` (for the add picker), the `forms` it draws (`card`, `line`, `chip`, `tile`, `row`), its `size` on a 12-column grid with the limits a person may resize it within, the taller `heights` its card takes in a column, what it `fits` (the kinds of area it goes in; default `dashboard`), what it `needs` of its area's context (a `space`, a `conversation`), its `settings` as `FieldSpec`s (drawn with the kit's form; a placement keeps the values as JSON), and `when` it is offered (the hub has what it reads). Its `render` gets the form, its settings and the area's context.
- A **widget area** is where a view shows widgets the person arranges: `{ id, label, accepts?, provides?, zones }`. `accepts` names the kinds of widget it takes, `provides` what its context gives them, and each **zone** (`WidgetZoneDef`) is a column, a bar or a grid with the forms it allows.
- `widgetVerdict(widget, area, zone?)` says whether a widget may go there, and why not: the area accepts what it fits and provides what it needs, and the zone has a form it draws. It is the `Verdict` the navigation's arrangement gives (section 5.13), and a refused drop shows its words.
- A **board** (`createWidgetBoard({ area, widgets, initial, context, store? })`) holds a person's layout of an area: each placement's zone, form, size and settings. `initial` may be a function, so a dashboard of what modules contribute follows them until the person arranges it. `keepWidgetLayout` keeps a layout on the device and through `sparrow.hub.prefs` (section 5.11); in a space, the person's own layout is theirs there and the space's shared one shows through until they have one (Share with and Use … ’s while editing).

The parts draw a board: `sparrow.widget-board@1` hosts it around a view, `sparrow.widget-zone@1` draws one zone where the view puts it, `sparrow.widget-rows@1` the widgets that grew to a full row, `sparrow.widget-grid@1` the grid under a grid zone, `sparrow.widget-board-actions@1` its actions as buttons, and `sparrow.widget-dashboard@1` a whole area as one view (Home, a project's overview), with the one bar of Reset, Share and Done while editing: in the flow at the top of the area, so it covers nothing there, and kept in view as the area scrolls. A view with a head of its own offers Edit widgets there only while the board isn't edited.

Editing a board in place is the spec's [editing and sharing widget layouts](https://github.com/aiviarium/specs/blob/main/crow/spec/widgets/editing.heron.md). A view with an area of its own (a chat's side) makes its area and board once (`createWidgetBoard` with its `context`), hosts it in `WidgetBoard`, puts each `WidgetZone` where its layout has room (`grow` in `WidgetRows` for what expands), gives its widgets a kind of their own (`fits: ["chat"]`), shows `WidgetBoardActions` (or `board.actions()` in its own head), and keeps the layout with `keepWidgetLayout` under a key of its own.

## 6. Choosing the shell

The top-level schema annotation `web.ui.shell` (core section 9.4) names the module, by `id`, that has shell rank in section 2.3. It is a top-level annotation because client-wide settings come from the hub, never from a facet. Without it, only the client's own code has shell rank. A shell module typically mounts into the element its host offers it and mounts the overlay outlet there.

The built-in shell (`mountShell`) is one frame with **layouts**. The frame paints the backdrop and holds what every layout shares: the command palette, the context menus and the history keys. A layout only arranges the same navigation, pages and parts; the look is the theme's. The workbench is the shell; a phone shows the immersive layout, and a mount may ask for it (`mountShell(el, ctx, { layout: 'immersive' })`) for a full-screen use. There is no switch between them: turning a window into a phone and back redraws the arrangement and keeps the location and everything open.

Both layouts draw their bar across the top with one part, the **app bar** (`sparrow.app-bar@1`): the app's mark at the start, then the history and the way here, a middle on the window's centre line, and an end with actions and the shell's controls. A shell that overrides it restyles both. In a desktop app without a frame (Crow's, with no window buttons; macOS keeps its traffic lights over the bar's start) it is the window's title bar: its empty parts drag the window, and it keeps clear of any window controls drawn over the page (`window`, CSS `titlebar-area-*`).

How the two layouts arrange the navigation, the tabs and the panels is the spec's [shells](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/shells.heron.md) and [tabs](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/tabs.heron.md). The code they share:

- `formFor` picks how a collection lays out for the layout and the place (tiles in the immersive stage, a table in the workbench's, a list beside the stage or in the navigation); a collection's own `layout` wins.
- `nav.hasPages(ref)` says whether a thing opens with its pages as a strip of tabs; `nav.shownAt` gives what an editor group that isn't focused draws, so a page drawn there reads its place from its `target`, not from `nav.location()`.
- Moves into Settings are taken by `nav.claim` and shown in the window of `settings-dialog.tsx` (the kit's `Dialog` at `size: 'xl'`), whose side is `nav.levelOf` Settings' level; a location restored with `nav.restore` is never claimed.
- `menuExtras` adds the shells' own entries (Open in new tab, Open to the side) to a context menu. `queryMenu(state)` gives a collection's view options as menu items for a pane head.
- A page's own tools in the immersive layout off a phone go on a rail at the end edge with `ViewRail` and `RailButton`.

## 7. Tokens and themes

The client's stylesheet (`packages/kit/src/styles/`, with `tokens.css`) draws every default from CSS custom properties, the **tokens**, so a hub, shell or app can restyle the defaults without overriding parts. Like the classes, they belong to the client's fallback, not to this contract.

- **Layers.** The stylesheet declares the cascade layers `base-ui, reset, tokens, components, app, theme, user`, in that order, and keeps its own rules in `reset`, `tokens` and `components`. Rules a shell or app puts in a later layer, or leaves unlayered, win over the defaults whatever their specificity.
- **Focus.** A focused control draws one ring, `--sp-focus`. A text box that holds its entry with other things (an input group, a combobox, tags, a time input, the palette's and the omnibox's fields) draws the ring on `:focus-within`, and the input, text area or editable inside it draws no ring, outline or border of its own. A module's own box gets the same by carrying the `sp-input` class.
- **Themes** are token sets, chosen with `data-theme="dark"` or `data-theme="light"` on any element; the nearest one wins. Dark is the default.
- **Tokens** a theme or app may set, on `.sp-ui` or any element around it:
  - surfaces, lines and text: `--sp-bg`, `--sp-surface`, `--sp-raised`, `--sp-field`, `--sp-hover`, `--sp-active`, `--sp-line`, `--sp-line-strong`, `--sp-text` to `--sp-text-4`;
  - tones: `--sp-ok`, `--sp-warn`, `--sp-danger`, `--sp-info`; label hues, which tell things apart and mean nothing: `--sp-hue-sky`, `-teal`, `-mint`, `-amber`, `-ember`, `-rose`, `-orchid`;
  - the accent: `--sp-accent`, with `--sp-on-accent` for what is drawn on it. Its family (`--sp-accent-text`, `--sp-accent-soft`, `--sp-focus`) is worked out again on every `.sp-ui` element, so an accent set on any element reaches it;
  - radius: `--sp-radius-xs` to `--sp-radius-2xl`, `--sp-radius` and `--sp-radius-full`;
  - density: `--sp-control-sm`, `--sp-control`, `--sp-control-lg`, `--sp-input`, `--sp-row-sm`, `--sp-row`, `--sp-row-lg`. The defaults are comfortable (36px rows, 44px in lists and tables); the person's density multiplier makes them compact;
  - type: `--sp-font`, `--sp-mono` and the sizes `--sp-fs-micro` to `--sp-fs-display`.
  - code: `--sp-syn-k` (keywords), `-s` (strings), `-f` (functions), `-t` (types), `-n` (numbers), `-c` (comments) and `-p` (punctuation), each readable on `--sp-bg`, `--sp-surface` and `--sp-field`.
  - layers: what sits on the backdrop, lowest first. The **ground** lies on the backdrop: `--sp-dim` of its colour over the picture, which `--sp-ground-filter` blurs and darkens. The **panels** lie on the ground: `--sp-layer-0` to `--sp-layer-3` (menus, dialogs, popovers) and `--sp-layer-field` are the solid colours above let through by `--sp-veil`; higher layers keep more of their colour. Parts paint backgrounds with layers, not the solid names, so transparency reaches them. `--sp-panel-filter` is what a panel lying on the ground (the workbench's frame, a main area) blurs and darkens behind it, and `--sp-layer-blur` what anything floating blurs, both only while `data-translucent` is on the root. With `data-chrome="raised"` the workbench's chrome (its bars and rails) is the panel and its frame lies on the ground: the chrome shows the backdrop through both (`--sp-chrome-filter`), and the frame shows it as the ground does.
  - the backdrop: `--sp-ground` and `--sp-backdrop-image` (the built-ins Glow, Dusk, Tide and Moss are `data-backdrop` on the root; unset is `--sp-backdrop-default`, a faint accent glow). A wallpaper gets `--sp-backdrop-dim`, a halo (`--sp-ground-halo`) under text drawn on the ground, and muted text one step up. The window itself is never see-through.

The person's **appearance** is a theme (`system`, `light` or `dark`; unset leaves the page's own), an accent colour, multipliers for the radius and density tokens, the backdrop, the ground and the panels as layers (each a transparency, a blur in px and a darkening; `layerOf` fills in the defaults), whether the chrome is raised, and icon labels: a name under each tile of the immersive rail, as desktop icons have (`data-icon-labels` on the document element). `appearance()` gives the page's, kept on the device and applied to the document element as `data-theme` and token overrides; the shell applies it when it mounts, and the client's Settings screen shows `AppearanceSettings`.

### 7.1 Phones

A window up to 720px wide, or a touch screen in landscape under 500px tall, is laid out as a **phone** ([phone viewport](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md)). The client sets `data-phone` on the document element while it is one, and the density and type tokens take the phone's values (`--sp-phone-*`: taller rows, 15px body text, 16px in fields, hit areas of at least 44px). Safe areas come from `--sp-safe-top`, `--sp-safe-bottom`, `--sp-safe-left` and `--sp-safe-right`. What changes on a phone is the spec's [phones first class](https://github.com/aiviarium/specs/blob/main/crow/spec/principles.heron.md) and [shells](https://github.com/aiviarium/specs/blob/main/crow/spec/navigation/shells.heron.md).

### 7.2 The playground

The web client serves a playground at `/playground/` (and `npm run playground` in `packages/ui/` serves it alone): a page for every `sparrow.*@1` part with its props, both themes, token overrides, a phone-width frame, and both shells on an in-memory hub. A module adds pages of its own by registering parts named `<namespace>.playground.<page>@<major>`; the playground lists them under Modules and draws each with no props.
