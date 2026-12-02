# Crow UI (host API, sparrow.ui v1)

> Crow's UI contract for web modules, on top of Sparrow's Web Profile (Sparrow's `core.md`, section 9.4): the part of the browser client's host API that modules and Crow's integrations draw their UI through. It moved here from Sparrow's `spec/ui.md` when the UI left Sparrow; the part names (`sparrow.*@1`), classes (`sp-*`) and tokens (`--sp-*`) keep their names.

A web module runs on the client and draws its own UI with React. It does not know which shell it runs in: the client's built-in fallback, a design system such as nocturne, or a product's own shell. This document gives modules a small set of named, overridable building blocks (**parts**) and a shell-neutral **navigation tree**, so a module looks right in any shell, and a shell can restyle or replace anything a module draws.

Only two things here reach the wire: the `ui.*` schema annotations (section 4.3) and the top-level annotation `web.ui.shell` (section 6). Everything else is the client's host API: it is versioned with `hostApi` (core section 9.4), and adding this contract is a minor version.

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

Each name has a stack of **layers**, of three ranks: **default**, **module** override and **shell** override.

- `ui.part(name, Default)` adds a default layer and returns the part's component. `ui.part(name)` returns the component without adding a layer: it draws whatever is registered under the name, and nothing while nothing is. A module draws another module's part this way, the "use it if it is there" case.
- `ui.override(name, Impl)` adds a module or shell layer, as the caller's rank (section 2.3) says, and returns a function that removes it.
- **Resolution:** the highest rank wins, and within a rank the latest added. `Impl` is called as `Impl(props, Next)`, where `Next` is a component that draws the next layer down with whatever props it is given, and nothing below the last layer. An override can therefore wrap, delegate or replace the part, case by case.
- Resolution is live. When a layer is added or removed, every mounted instance of the part redraws with the new top layer.
- Layers a module added are removed when the module is disposed.
- `ui.has(name)` reports whether any layer is registered. `ui.overrides()` lists all layers, with name, rank and owner, for debugging.

### 2.3 Ownership

- A module's **namespace** is the name of the facet that ships it, without the `<peer-id>/` prefix a hub may add (core section 10.8). A module may add defaults and module overrides only to names in its namespace: names that start with the namespace followed by a dot.
- The **shell** may override any name. The shell is the client's own code, and the module whose id the top-level annotation `web.ui.shell` names (section 6).
- The shell may **grant** a module more namespaces, as name prefixes (`acme.` covers every name that starts with `acme.`), or every name (`*`). A granted module still adds module-rank layers, so the shell's own layers stay on top.
- A call outside these rules fails with an error and changes nothing.

## 3. The kit

The kit is the set of `sparrow.*@1` parts. The client registers a default for every one of them (its fallback), so every name in the list always draws. A shell restyles the client by overriding them. Props marked `?` are optional; `children` is any React node.

The client's defaults mark their root element with `data-part`, the part's local name (`button`, `table`, `dialog`), and carry their state in attributes: `data-variant`, `data-size` and `data-tone` from the props, and `data-busy`, `data-selected`, `data-invalid` and the like while they hold, beside Base UI's own state attributes (`data-open`, `data-highlighted`, `data-checked` and the like). A theme styles a part through these and the tokens of section 8 instead of overriding it. Neither the attributes nor the classes are part of this contract; a shell that overrides a part draws what it likes.

**Shared types**

```ts
type Tone = "neutral" | "info" | "ok" | "warn" | "danger"
type MenuItem = { label: string; icon?: string; danger?: boolean; disabled?: boolean; group?: string; run: () => void }
type Hue = "sky" | "teal" | "mint" | "amber" | "ember" | "rose" | "orchid"  // tells things apart, means nothing
type Choice = { value: string; label?: string; icon?: string; help?: string; disabled?: boolean }
```

The controls below are controlled: they show `value` and call `onChange` with the new one. Each takes `id?`, `disabled?` and, where it applies, `readOnly?`, `invalid?` and `placeholder?`. `label` names a control that has no visible label; inside `sparrow.field@1` the field's label names it, through `for` for a control that is one element and through `labelledBy` (the label's id, `<for>-label`) for a group.

| Part | Props |
|---|---|
| `sparrow.icon@1` | `name`, `size?: "sm" \| "md"`. Names from the Lucide set; a name the shell does not know draws nothing. |
| `sparrow.button@1` | `children?`, `icon?`, `variant?: "default" \| "primary" \| "danger" \| "ghost"`, `size?: "sm" \| "md"`, `busy?`, `disabled?`, `type?: "button" \| "submit"`, `title?`, `onClick?` |
| `sparrow.icon-button@1` | `icon`, `label` (its accessible name and its tooltip), `variant?`, `size?`, `busy?`, `disabled?`, `shortcut?` (shown in the tooltip), `onClick?` |
| `sparrow.tooltip@1` | `content` (plain text), `children(triggerProps)` (draws the trigger with the props spread on it), `shortcut?`, `side?: "top" \| "right" \| "bottom" \| "left"`, `type?: "label" \| "description"`. Opens on hover and focus, never on touch: not on a phone or a touch screen, nor for a press by a finger or pen. |
| `sparrow.info-tip@1` | `children` (the tip), `label?` (the button's name, default "More information"). Opens on hover, focus or a press. |
| `sparrow.avatar@1` | `name`, `src?`, `size?: "xs" \| "sm" \| "md" \| "lg"`, `kind?: "person" \| "thing"`, `hue?: Hue`, `decorative?`. Initials until the picture loads, and if it fails. |
| `sparrow.avatar-stack@1` | `people: { name, src? }[]`, `max?` (default 4, then +N), `size?` |
| `sparrow.identicon@1` | `seed`, `size?: "sm" \| "md"`, `label?` (without it, decorative). The same seed always draws the same image. |
| `sparrow.count@1` | `value`, `max?` (default 99, then "99+"), `tone?` |
| `sparrow.chip@1` | `children`, `icon?`, `hue?: Hue`, `onRemove?` (draws a remove button named after the chip), `disabled?` |
| `sparrow.status-dot@1` | `tone`, `label?` (names it when no text does), `pulse?` |
| `sparrow.kbd@1` | `keys?` (a shortcut such as `"mod+k"`, drawn for the platform), `children?` (text as it is) |
| `sparrow.truncate@1` | `text`, `middle?` (keeps the end, for ids), `lines?`, `mono?`. The whole text is in the title. |
| `sparrow.skeleton@1` | `shape?: "text" \| "block" \| "circle"`, `lines?`, `width?`, `height?` |
| `sparrow.spinner@1` | `size?: "sm" \| "md" \| "lg"`, `label?` (read out, default "Loading") |
| `sparrow.progress@1` | `value: number \| null` (null: under way, how far unknown), `max?`, `label?`, `showValue?`, `tone?` |
| `sparrow.actions@1` | `items: (MenuItem & { primary?, busy? })[]`, `label?` (names the overflow menu, as "atelier actions"), `max?: 1 \| 2` (default 2), `size?`. A record's or a section's actions (section 3.6): the items marked `primary`, else the first that is not destructive, as buttons, up to `max`; the rest in a menu after them. Destructive items are always in the menu. A menu that would hold one item that is not destructive shows it as a button instead. Draws nothing without items. |
| `sparrow.menu@1` | `items: MenuItem[]`, `label?` (the trigger's accessible name and the menu's), `icon?` (the trigger's icon, default a "more" icon), `trigger?: "button" \| "context"`, `children?`. With `"context"` there is no button: a right-click, a long press, Shift+F10 or the menu key on `children` opens it, by the pointer. Destructive items go last, behind a line, and a line goes where `group` changes. From a button it is a sheet on a phone. |
| `sparrow.badge@1` | `children`, `tone?` |
| `sparrow.state@1` | `tone`, `children` (a short status: a dot and a word) |
| `sparrow.callout@1` | `tone?`, `title?`, `children`, `actions?` |
| `sparrow.empty@1` | `title`, `children?`, `icon?`, `actions?` |
| `sparrow.stat@1` | `label`, `value`, `hint?`, `tone?` |
| `sparrow.props@1` | `items: { label, value, mono?, copy?, help? }[]` (a definition list; `copy` is text a button puts on the clipboard), `label?`, `stacked?` (each label over its value, as on a phone) |
| `sparrow.rows@1` | `items: RowItem[]`, `empty?`, `label?`, `selected?: string[]`, `onSelect?(ids)` (a checkbox per row, and the selection keys), `loading?`, `error?: ListError`, `virtual?`, `height?`, `plain?`. The kit's list layout (section 3.5): consecutive items with the same `group` are drawn under a heading; rows are one tab stop and move, select and open with the keys; past 100 rows only those in view are drawn. `plain` leaves out the box and the lines between rows, for rows on a page or in a shell's column. |
| `sparrow.list-row@1` | `RowItem` (`id`, `label`, `sub?` (the meta line), `icon?` \| `avatar?: { name, src? }` \| `lead?` (the leading mark), `tone?`, `end?` (the trailing state), `onOpen?`, `menu?: MenuItem[]`, `group?`, `disabled?`, `dim?`, `text?` (for typeahead when `label` is not a string)), `selectable?`, `selected?`, `onSelectChange?(on)`; set by the list that draws it: `pos?`, `setsize?`, `tabIndex?`, `onPress?(event): boolean`. One row of the list layout (section 3.5): the leading mark, the title over its meta, the trailing state, then the menu, which is behind a button at the row's end and is also its context menu (section 3.4). A row alone that opens is a tab stop and opens on Enter. |
| `sparrow.table@1` | sections 3.1 and 3.5 |
| `sparrow.filter-bar@1` | `filters: { key, label, options: Choice[], single? }[]`, `value: Record<key, string[]>`, `onChange(value)`, `search?: { value, onChange, placeholder? }`, `end?`. Each filter opens a popover of checkboxes; each value that is on shows as a removable chip, with "Clear all". |
| `sparrow.selection-bar@1` | `count`, `actions: MenuItem[]` (destructive last), `onClear`, `noun?(count)` (for "3 machines selected"). Shown while `count` is above 0, as a toolbar the arrow keys move through. |
| `sparrow.tree@1` | `items: TreeNode[]` (`{ id, label, icon?, meta?, tone?, children?, disabled? }`; `children: []` is a branch that loads), `label`, `selected?`, `onSelect?(id \| null)`, `onOpen?(id)` (Enter or a double click), `expanded?`, `onExpandedChange?`, `current?`, `onLoad?(id): Promise<TreeNode[]>`, `menu?(node): MenuItem[]`, `virtual?`, `height?`. Past 100 open nodes it draws only those in view, flat, each placed at its row (section 3.5), and keeps which branches are open itself while `expanded` is not given. |
| `sparrow.trail@1` | `crumbs: Crumb[]` (`nav.trail()`, section 5.7), `label?`. A crumb with `siblings` has a switcher beside it. On a phone it collapses to back and the current title. |
| `sparrow.history-arrows@1` | `behind: Stop[]`, `ahead: Stop[]` (`nav.stops()`, section 5.8), `onBack()`, `onForward()`. Right-click on an arrow lists its stops. |
| `sparrow.tabs@1` | `tabs: { id, label, icon?, count?, disabled?, render?() }[]`, `label` (names the tab list), `value?` (controlled; an id that is missing or disabled shows the first enabled tab), `defaultValue?`, `onChange?(id)`, `variant?: "tabs" \| "segmented"`, `fill?`, `activation?: "automatic" \| "manual"`, `keepMounted?`, `onClose?(id)` (a close button on each tab; Delete and a middle click close too), `closeLabel?(tab)`, `menu?(tab): MenuItem[]` (the tab's context menu, section 3.4; with `onClose` it ends with Close and Close others, which call `onClose` once per tab), `end?` (after the strip, kept in view). When any tab has `render`, the chosen tab's panel is drawn under the strip; otherwise the strip is drawn alone and the caller shows what the tab means. A single tab, without `onClose` or `end`, draws only its panel. A count shows above zero. Tabs that don't fit scroll sideways with the chosen one kept in view, and a menu at the end lists those out of sight. |
| `sparrow.command-palette@1` | `open`, `onClose()`, `search(text): PaletteSection[]`, `actions?: PaletteSection[]` (listed after `>`), `views?: PaletteCommand[]` (after `:`), `placeholder?`, `label?`. A command is `{ id, label, hint?, icon?, shortcut?, keywords?, run() }`; the palette ranks each section by where the text matches. Full screen on a phone. |
| `sparrow.split@1` | `first`, `second`, `id?` (keeps the sizes on the device), `orientation?`, `size?`, `min?`, `max?` (percent, or `px`, `rem` or `%` strings), `end?` (size the second pane), `collapsible?`, `label?` (the handle's name). On `react-resizable-panels`. |
| `sparrow.appearance-settings@1` | `appearance?` (default: the page's). Theme (system, light or dark), accent, corners, density and icon labels. |
| `sparrow.code-block@1` | `code`, `language?` (ts, js, rust, py, sh, go, json, css, yaml, toml; anything else is plain), `title?`, `startLine?`, `lineNumbers?` (default true), `currentLine?`, `errors?: { line, from, to, message? }[]` (a wavy underline, the message under the line), `copy?` (default true), `actions?`, `bare?`, `wrap?`, `maxHeight?` |
| `sparrow.log-viewer@1` | `entries: { id?, text, at?, level?: "debug" \| "info" \| "warn" \| "error" }[]` (oldest first), `title?`, `label?`, `follow?` (default true: keeps the newest line in view while the reader is at the bottom, with a button back to it), `wrap?` (where the wrap switch starts), `timestamps?`, `copy?`, `actions?`, `empty?`, `height?`, `bare?`. Past 300 lines a log that does not wrap draws only the lines in view, with the window maths of section 3.5. |
| `sparrow.terminal@1` | `stream: TerminalStream` (read once when it mounts; another stream is another part), `label` (names the terminal), `onTitle?(title)` (OSC 0 and 2), `onCwd?(path)` (OSC 7), `onLink?(url)` (OSC 8 and detected links; default a new window), `confirmClipboard?(text): Promise<boolean>` (asked before a program sets the clipboard with OSC 52; without it the part refuses), `scrollback?` (lines, default 10000), `fontSize?`, `keyRow?` (Esc, Tab, sticky Ctrl and Alt, arrows and a few symbols; default on a phone), `autoFocus?`. `TerminalStream` follows herdr core's attach: `onData(fn)` (the first paint, then output), `onClose?(fn)`, `onResize?(fn)` (the size changed elsewhere), `input(bytes, automatic)` (automatic for the emulator's replies to queries, sent as hc's AUTOMATIC_INPUT so they never count as typing), `credit(n)` (sent once n bytes are drawn), `resize(cols, rows)` (when the part fits its pane), `focus(focused)`, `facts?(payload)`, `observe?` (watching only: no input, no resize, no key row). `hcFrames(channel, id)` gives one over hc's frames on a byte channel. Keys typed in the terminal stay in it, the shell's shortcuts included; its context menu has Copy, Paste, Select all, Find and Clear. Colours come from the `--sp-term-*` tokens and follow the theme. |
| `sparrow.json-view@1` | `value`, `label?`, `open?` (levels open at first, default 1), `copy?`. A tree: arrow keys move and open, values coloured by type, branches summarised as `{n}` or `[n]`. |
| `sparrow.copy-block@1` | `text`, `label?`, `secret?` (dots until shown, hidden again after a minute), `multiline?` |
| `sparrow.widget@1` | `title?`, `figure?` (a large reading in the widget's hue), `value?`, `unit?`, `hue?: "accent" \| "ok" \| "warn" \| "danger" \| "info"`, `size?: "row" \| "sm" \| "md" \| "lg"`, `axis?: string[]`, `caption?`, `foot?` (at `lg`), `label?`, `onOpen?`, `children` (the live part). Exported as `WidgetCard`, since `Widget` is the contribution type of section 5.2; a widget contribution can draw one. |
| `sparrow.sparkline@1` | `values: number[]`, `label`, `variant?: "bars" \| "wave"` |
| `sparrow.gauge@1` | `value` (0 to 100), `label`, `display?` |
| `sparrow.ring@1` | `value` (0 to 100), `label`, `size?: "sm" \| "md"` |
| `sparrow.uptime@1` | `days: ("up" \| "down" \| "none")[]`, `label` |
| `sparrow.meters@1` | `items: { label, value, display?, hue? }[]`, `label`. Each row is a meter; rows without a hue take the label hues in turn. |
| `sparrow.value@1` | `spec: FieldSpec`, `value` (one value, read-only, as the field kind shows it) |
| `sparrow.text-field@1` | `value: string`, `onChange`, `label?`, `type?: "text" \| "email" \| "url" \| "tel"`, `mono?`, `maxLength?`, `icon?`, `suffix?` (a unit after the text), `clearable?`, `autoComplete?` |
| `sparrow.search-field@1` | `value`, `onChange`, `label?` (default "Search"), `shortcut?` (shown while empty), `onSubmit?(value)` on Enter |
| `sparrow.text-area@1` | `value`, `onChange`, `label?`, `rows?`, `autoResize?`, `mono?`, `maxLength?`, `onSubmit?(value)` on mod+Enter |
| `sparrow.number-field@1` | `value: number \| undefined` (empty is undefined), `onChange`, `label?`, `min?`, `max?`, `step?`, `unit?`, `stepper?` (minus and plus buttons) |
| `sparrow.password-input@1` | `value`, `onChange`, `label?`, `newPassword?` (for password managers). A button shows and hides it. |
| `sparrow.switch@1` | `checked`, `onChange(checked)`, `label?` (text after it, the same in both states), `disabled?`, `readOnly?`. For a setting that applies at once. |
| `sparrow.checkbox@1` | `checked: boolean \| "mixed"`, `onChange(checked)`, `label?`, `ariaLabel?` (when nothing visible names it), `disabled?` |
| `sparrow.radio-group@1` | `value`, `options: Choice[]`, `onChange`, `label?` or `labelledBy?`, `orientation?: "vertical" \| "horizontal"` |
| `sparrow.segmented@1` | `value`, `options: Choice[]`, `onChange`, `label?` or `labelledBy?`, `size?: "sm" \| "md"`, `fill?` (shares its row's width) |
| `sparrow.slider@1` | `value: number`, `onChange`, `min?`, `max?`, `step?`, `label?` or `labelledBy?`, `unit?`, `showValue?` (default true) |
| `sparrow.select@1` | `value: string` ("" for none), `options: Choice[]`, `onChange`, `label?` or `labelledBy?`, `noneLabel?` (a first choice that sets it back to none). A sheet on a phone. |
| `sparrow.combobox@1` | `value: string`, `options: Choice[]`, `onChange`, `label?`, `allowCustom?` (text that matches no choice can be the value), `empty?` (shown when nothing matches) |
| `sparrow.tag-input@1` | `value: string[]`, `onChange`, `label?`, `suggestions?: string[]`, `create?` (default true: typed text becomes a tag), `max?`. Tags are chips with remove buttons named after them. |
| `sparrow.date-picker@1` | `value: string \| null` (an ISO day, `"2026-10-16"`), `onChange`, `label?`, `min?`, `max?`. Typed in the reader's language or picked from a calendar. |
| `sparrow.time-input@1` | `value: string \| null` (24-hour, `"14:30"`), `onChange`, `label?` or `labelledBy?`, `seconds?`. Shown on the reader's clock. |
| `sparrow.inline-field@1` | `value`, `onCommit(value)` (on Enter or leaving it, when changed; Escape puts the value back), `label` (its accessible name), `placeholder?`, `variant?: "title" \| "text" \| "mono"`, `readOnly?` |
| `sparrow.field@1` | `label`, `help?`, `error?`, `required?`, `for?` (control id), `children` (the control) |
| `sparrow.field.<kind>@1` | section 4.2 |
| `sparrow.form@1` | section 4.4 |
| `sparrow.schema-form@1` | section 4.4 |
| `sparrow.row-editor@1` | `columns: FieldSpec[]` (each cell is its kind's control), `value: Record<key, unknown>[]`, `onChange(rows)`, `label`, `add?` (the add button's text), `newRow?()` (default: the columns' defaults), `title?(row, index)`, `problems?` (by `"<index>.<key>"`), `empty?`, `max?`, `readOnly?`. A grid under the column titles; on a phone, a card per row. |
| `sparrow.setting-row@1` | `label`, `description?`, `for?` (the control's id), `children` (the control), `danger?`. The label and description on the left, the control on the right; stacked on a phone. |
| `sparrow.dialog@1` | `open`, `onClose`, `title`, `description?`, `size?: "sm" \| "md" \| "lg"`, `footer?`, `children` |
| `sparrow.flow@1` | `open`, `onClose`, `title`, `steps?: { id, label }[]`, `step?`, `heading?`, `description?`, `onBack?`, `closeLabel?`, `footer?`, `size?: "sm" \| "md" \| "lg" \| "full"`, `children`; section 3.3, `required?` (no close button, and Esc does nothing) |
| `sparrow.confirm@1` | `title`, `body?`, `confirm?` (button label), `danger?`, `onResult(ok: boolean)` |
| `sparrow.prompt@1` | `title`, `body?`, `field: FieldSpec`, `value?`, `confirm?`, `onResult(value \| undefined)` |
| `sparrow.toasts@1` | `items: Toast[]`, `dismiss(id)`; draws the queue of section 3.2, times each toast and calls `dismiss` when it goes |
| `sparrow.popover@1` | `trigger(props)` (draws the trigger with `props` spread on it), `children`, `title?`, `side?`, `open?`, `onOpenChange?`. A sheet on a phone. |
| `sparrow.hover-card@1` | `trigger(props)`, `children` (a preview: nothing in it can be reached only from here), `side?`, `delay?` (ms, default 500). Not on touch screens. |
| `sparrow.context-menu@1` | `items: MenuItem[]`, `children` (the area), `label?` (default "Actions"). Draws `sparrow.menu@1` with `trigger: "context"`: the area is a tab stop of its own, for an area with nothing focusable in it. An item that is focusable or holds something focusable uses `itemMenu` or `WithMenu` instead (section 3.4). |
| `sparrow.sheet@1` | `open`, `onClose`, `title`, `description?`, `side?: "bottom" \| "start" \| "end"`, `snapPoints?` (fractions of the screen, `"<n>px"` or `"content"`; the first is where it opens), `children`, `footer?` |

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
- On a phone the table is drawn in the kit's list layout (section 3.5), its sort in a menu over the list. `phone: "table"` keeps the table, scrolling sideways.
- `keyedRows(key)` gives a reactive list with `upsert(row)`, `remove(key)` and `reset(rows)`, for tables fed by a stream.

### 3.2 Toasts, confirm and prompt

`ui.toast({ title, description?, tone?, duration?, action?: { label, run } })` queues a toast and returns its id; `ui.dismiss(id)` removes it. A toast shows for 5 seconds, or `duration` milliseconds, and `duration: 0` keeps it until it is closed; one with an action stays for at least 8 seconds, so an undo can be reached. The time stops while the pointer is on the toasts or focus is in them, and F6 moves focus to them. A danger toast is announced at once, others at the next pause. Confirm and prompt are alert dialogs: a click outside does not close them, and Escape answers no. `ui.confirm(opts): Promise<boolean>` and `ui.prompt(opts): Promise<value | undefined>` draw `sparrow.confirm@1` and `sparrow.prompt@1` in the client's overlay outlet. Whatever owns the screen mounts that outlet once (`<Outlet />`).

### 3.3 Flows

A **flow** is a task done in steps that takes the whole window while it lasts, the way the hub's sign-in does: making something, connecting something. `sparrow.flow@1` draws the frame: the flow's `title` in a bar with Back (when `onBack` is given) and a close button (`closeLabel`, default Cancel), the `steps` with the current `step` marked, and one centred column with the step's `heading`, `description`, content and `footer` buttons; `size: "full"` makes that column fill the window below the bar, for content that is a surface of its own, such as a remote desktop. Esc leaves it through `onClose`, unless something inside the flow handled the key. The module keeps the state and decides what each step shows; a shell that wants flows elsewhere, such as in a side sheet, overrides the part.

### 3.4 Context menus

Every item a person can act on has one list of actions, declared once, which shows in two places: behind the item's visible menu button, where it has one, and as its **context menu**. The browser's own context menu never shows in a shell.

- A part's `menu` prop is both: `sparrow.table@1`'s `menu(row)`, `sparrow.list-row@1`'s and so `sparrow.rows@1`'s `menu`, `sparrow.tabs@1`'s `menu(tab)`, `sparrow.tree@1`'s `menu(node)`, and the `menu` of a navigation entry or item (section 5.12). A module that hands its actions to these parts writes nothing more.
- `itemMenu(items, { label? })` gives any element the same, as a ref: `<div ref={itemMenu(() => actionsFor(x))}>`. `items` is a list or a function, read when the menu opens, so it is always current (the function gets the element the menu was opened on, for a list that finds its row itself); an empty list opens nothing and lets an item around it answer. `<WithMenu items label?>` wraps content in an element that takes no room (`display: contents`) and does the same. Both register on the element; nothing listens per item.
- `openMenu(at, items, { label?, back? })` opens the same menu from code, at a point or under an element; `closeMenu()` closes it. One such menu is open at a time.
- `<PointMenu at onClose label?>` is the controlled form, for a surface that keeps its own menu, such as an editor: `at` is `{ x, y, items, back? }` or nothing. Each opening draws a menu of its own, so one opened from an entry of the last (a group, "Turn into…") shows as a fresh menu while the last one closes. It is a sheet on a phone; a sheet opened from an entry of the last one takes its place at once instead of sliding up again.

What opens it, on the innermost item under the pointer or holding focus:

- A **right-click**: the menu opens at the pointer, with focus on the menu, and goes back where it was (the pressed control, else the item's own menu button) when it closes.
- **Shift+F10** or the **menu key** on the item or anything focused inside it: under the focused element, with focus on the first entry.
- A **long press** on a touch screen (500 ms without moving more than 8 px): at the finger, as a popover beside it rather than a sheet, since the finger is where the person is looking. The click that ends the press is swallowed, and a press that moves (a scroll) opens nothing. The OS's callout and text selection are off on items with a menu under a coarse pointer.

The entries are drawn as in `sparrow.menu@1`: destructive ones last behind a line, a line where `group` changes.

**Focus and Escape.** A menu takes focus when it opens, from a text field or an editor too, so the arrows and Escape reach it rather than the text, and gives focus back when it closes (to `back`, by default what had focus). Escape in it closes it and goes no further: the event is marked handled and stopped at the menu, so neither a shell nor a module's handler on the page also takes it.

**Under a shell.** `bindContextMenus()` makes the page a shell's: both shells and the playground call it, and it returns the disposer. Items' menus work without it. With it:

- A right-click anywhere else opens nothing, not the browser's menu either. A link to a web address gets Open in a new tab and Copy link.
- In a **text field**, a text area or an **editable** (`contenteditable`), and on **selected text** where the pointer is on the selection, a kit menu titled "Edit" with Cut, Copy, Paste and Select all, ahead of any item's menu around it. Cut and Copy are disabled without a selection; Cut and Paste are left out of a read-only or disabled field; a password field offers neither Cut nor Copy; Select all is disabled when there is no text. Selected text outside a field gets Copy and Select all, which selects the text of the view it is in. Copy and Cut use the browser's own commands, then `navigator.clipboard`; Paste reads `navigator.clipboard.readText()` where the browser allows it and inserts at the selection the menu was opened on, keeping the field's undo, and where it does not, a toast says which keys paste.
- On a **touch screen** a long press on a text field or on selected text is left to the OS: its selection handles, magnifier and menu work better under a finger than a kit menu would. A long press elsewhere keeps the OS's text selection too; only links, images and buttons lose the browser's menu.
- An element with `data-browser-menu` keeps the browser's menu, for a module's canvas or frame that needs it.

**Claiming it.** The kit listens on `window` in the bubble phase and leaves alone a `contextmenu` (or key) event whose `defaultPrevented` is set, as the shells do with keys (section 5.10). An editor or view that wants its own menu, or the browser's, calls `preventDefault()` in its own handler, which runs first.

### 3.5 Lists and tables

Lists and tables are one system: `sparrow.table@1`, its list layout on a phone, `sparrow.rows@1` with `sparrow.list-row@1`, and the immersive shell's collections share one rows model, one list layout, one set of keys and one selection, the same virtual window and the same states. `sparrow.tree@1` and `sparrow.log-viewer@1` share the window. The model is in `kit/lists.ts` and `kit/virtual.ts` as pure functions, exported for a module that draws a list of its own: `sortRows`, `compareValues`, `nextSort`, `canSort`, `selectRows`, `gestureOf`, `allState`, `moveIndex`, `typeahead`, `resizeWidth`, `listSlots`, `offsetsOf`, `windowAt`, `indexAt`, `revealDelta`, and `rowKeys`, the controller the kit's lists use.

**Data model.** A list is rows with a stable key (`key(row)` for a table, `id` for rows) in the order the module gives, optionally cut into runs by a group (a heading before each run of the same `group`). Selection is a list of keys, owned by the module (`selected` and `onSelect`), kept in the list's order; keys no longer in the list drop out of it. A table's columns say how each is drawn, sorted, sized and laid out on a phone.

**The list layout.** One row of it is the **leading mark** (`icon`, `avatar` or `lead`; in a table, a `list: "lead"` column), the **title** (one line, cut with an ellipsis) over its **meta** line, then the **trailing state** (`end`; a table's `list: "end"` column, by default an end-aligned last column) and the menu. A selectable list puts a checkbox first. A row lightens on hover; a selected row takes the `--sp-active` fill, nothing else; the focused row has a ring inside its edge. A row that is disabled is faded and opens nothing; `dim` greys one out. On a phone rows are at least 44px tall and nothing in them waits for hover.

**Keys.** The rows of a list or table are one tab stop: Tab lands on the focused row, else the first selected one, else the first. On a row:

- ↑ and ↓ move one row, Page Up and Page Down a view's worth, Home and End to the ends. An arrow at the first or last row is left to the page, so a shell's own arrows (the immersive shell's) can move on.
- Typing jumps to the next row whose text starts with what was typed in the last 0.7 s; the same letter again steps through the rows starting with it. A table's row text is its title column's value.
- Enter opens the row (`onOpen`).
- With selection: Space toggles the row, Shift+Space selects from the anchor to it, Shift with an arrow extends the range, Cmd or Ctrl+A selects every row, and Escape clears the selection (only while something is selected; otherwise Escape is the shell's). A click with Cmd or Ctrl toggles a row and with Shift selects the range from the anchor; a plain click opens a row that opens, and selects alone one that does not. The anchor is the row last clicked or toggled on its own.
- Keys inside a control in a row (its checkbox, its menu button) are that control's; Shift+F10 and the menu key open the row's menu (section 3.4).

**Virtual rows.** Past 100 rows (100 open nodes in a tree, 300 lines in a log that does not wrap), or with `virtual: true`, a list draws only the rows in view and a few either side, with space above and below for the rest; `virtual: false` draws every row. Without `height` the list scrolls with whatever scrolls it (the nearest scrolling ancestor that has a height of its own, else the page), so a long list needs no box; with `height` it scrolls in a box of its own that tall. Rows of a list are taken to be one height, measured from the first one drawn, and group headings another; a long list's meta lines stay on one line so they are. Arrow keys and typeahead reach rows that are not drawn: the list scrolls the least that shows the row below a sticky head, then focuses it. When the focused row scrolls out of the drawn window, focus moves to the list itself, which keeps taking the keys, and the next arrow brings the row back. Screen readers get the real size: a list's rows carry `aria-setsize` and `aria-posinset`, a table carries `aria-rowcount` and its rows `aria-rowindex` (counting the head and group rows), and a selectable table's rows `aria-selected`. A tree's flat rows carry their level and position (`aria-level`, `aria-setsize`, `aria-posinset`).

**Sorting.** A table sorts on any column (section 3.1) by the column's `compare(a, b)` when it has one, else by `sortValue(row)`, else by its value. Values compare as numbers, dates and booleans by value, and as text by locale with numbers in it read as numbers ("web-9" before "web-10"); empty values (undefined, null, "") go last in both directions; the sort is stable. With `onSort` the module sorts instead. The list layout has no titles to press: a Sort menu over it lists the sortable columns, with the current one marked by its direction, and says what the rows are sorted by.

**Column widths.** A column starts at its `width`, else where the table's layout puts it. Dragging an edge (desktop, with the head shown) fixes every column at its drawn width the first time, so the others stay put, and the last column takes up the rest: on the page a column grows only into the last one's room, and in a box of its own the table may grow wider and scroll sideways. Columns have no edge when the table or column says `resizable: false`, and the last column has none. `minWidth` (default 48px) is the narrowest a column goes. A double click or Enter on an edge puts every width back.

**Kept per view.** `persist: "<id>"` keeps a table's sort (null for the rows' own order, chosen) and column widths across reloads in the nav store: `localStorage` in a page, under `sparrow.ui.list.<id>`. `nav.listPrefs(id)` reads them and `nav.setListPrefs(id, prefs)` merges into them, for a module that sorts on the server (`onSort`) and wants the same memory. The id is the view's, in the module's namespace ("rookery.machines"); two tables on one view take two ids. A controlled `sort` wins over the kept one.

**States.** In place of the rows: while `loading`, skeleton rows (a table keeps its head); with `error`, a danger callout with its `title`, its `detail` under it and a Retry button when it has `retry`; with no rows, `empty`, which is an `Empty` with a title and the action that starts the list, or nothing when it is not given. They are the same in a table, its list layout and rows.

**On a phone.** A table is drawn in the list layout unless `phone: "table"`: each column goes to its slot (`list`; by default the first column is the title, an end-aligned last column the end, the rest meta in the order given, and `list: "hide"` leaves one out). The keys, selection, virtual window, states and menus are the same; long-press opens a row's menu.

**The immersive shell** draws a collection's items as tiles (`sparrow.collection@1` in the `tiles` form), each item's mark and status on its tile, and keeps the item's menu off the tile (right-click, long press, Shift+F10 open it). Its spatial arrows enter the tiles at their tab stop and leave them at either end.

### 3.6 Record head actions

A record's head, a section's end and a table row show their actions with `sparrow.actions@1`: one or two buttons for what is done most, and a "more" menu for the rest. Destructive actions (remove, forget, sign out of everything) go in the menu, last and behind a line, never as a button beside the others. A head never shows a row of five buttons; an action that is rare goes in the menu even when there is room. The same items are the record's context menu (section 3.4) and its actions in the palette.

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

The contract describes **where the person is and what can be reached**, never how it looks. It is one typed tree of navigation **nodes**: pages, sections, subjects, collections and working sets. Every node kind has one meaning, so a shell knows what a grouping is for and draws it its own way, and a custom shell or style that replaces the navigation parts (section 5.12) changes all of navigation at once, with no other rules to follow.

**A module** says what there is and moves through `nav`, and nothing else:

- It contributes nodes (section 5.2) into **slots**: the root, a node of its own or someone else's, or every thing of a ref kind. Lists of things are collections (section 5.3), which carry their search, filters, sorting, grouping and actions with them.
- It moves with `nav.go`, `nav.open`, `nav.up`, `nav.setPage` and the panel calls (section 5.5), from its pages and its items' and commands' `run`.
- It draws only the content of a page, a panel or a layer. It never draws navigation: no back button, trail, title, tabs or segmented control that switch pages, no list that acts as a menu of pages, no filter buttons that act as folders, no search field over a list of things, and no toolbar of a list's actions. Those are nodes, and the shell draws them; a module that draws them itself draws them twice, and the shell's keys, trail, history and palette do not see them. `Tabs` and `Segmented` stay for content that does not change the location: sections of one form, the modes of one view.

**A shell** draws the tree for every module alike: the current level (section 5.6) with its pages, sections, collections and working sets, the trail and title (5.7), the history (5.8), the panels (5.9), and the commands, pages, items and collections in its palette. It binds the keys of 5.8 and 5.10. It draws navigation only through the navigation parts (section 5.12), so both renderers show one structure: the person finds the same things in the same place in either.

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
- `when?(): boolean`: listed only while true (what the person may use).
- `badge?(): number | { tone, label }`: a count above zero, or a state that marks something unusual (a failed job, an agent waiting on you). Nothing else.

The kinds:

- **page** `{ kind: "page", render: Component<{ target? }>, fill?, covers?, actions?(target?): MenuItem[], layer?: Component<{ target? }> }`: one destination. `render` draws it; a page `for` a kind always gets the thing as `target` (its `render` may require it, and the types say so), a page in the tree gets none. A node is either `in` a node or `for` a kind, not both. `fill` marks a page that is one big surface, a desktop or a terminal. `covers` names the panels whose content it already is (section 5.9). `actions` are what can be done here, drawn by the shell (in the console's head, at the end of the immersive bar) and in the palette. `layer` is drawn while the page is shown, by every renderer: the dialogs its actions open live there. A page `for` a kind gets its thing in `actions(target)` and as the `layer`'s `target`, so a thing's page declares its actions like any other (a host's "New service"), never as buttons it draws.
- **section** `{ kind: "section", fold?: "never" | "open" | "closed" }`: a static heading over its children (`in` set to its id, or `group` set to its label). `fold` says whether the person can fold it and how it starts; default `"open"`. A section is never a destination.
- **subject** `{ kind: "subject", actions?, layer? }`: somewhere the person goes into, with pages of its own: the hub's Settings, a module's area with several pages. Its children are the nodes `in` it. Opening it shows its first page; while inside, the navigation shows its children (section 5.6).
- **collection** (section 5.3): a list of things from data, with its query and actions.
- **set** `{ kind: "set", items(): Item[], active(): string | undefined, open(item), ops?: { close?(item), reorder?(ids) } }`: the **working set**, the things open right now in a subject: files and terminals in a workbench, the chats on a board. A shell may draw it as tabs or a dock; those are navigation, not tabs a page drew. Items carry `dirty` and `status`.

**A thing** opened from a collection is a subject of its own when its kind has more than one child (the pages, collections and sets `for` it): the navigation then shows them (section 5.6). A thing whose kind has one page shows that page, and the navigation stays where it was, with the item marked.

The shell's own screens are nodes too. The client registers `overview`, `nodes`, `access` and `settings` as subjects `in: "manage"`, each with its own page first, named by its short name (Hub, Peers, Hub access, This app), never by the subject's label again. A module adds a page or collection to one with `in: "settings"`; one with `order` below 0 comes before the screen's own page, and the screen then opens on it.

### 5.3 Collections

A **collection** is a set of things the person finds, filters and acts on: hosts, machines, jobs, chats, open files, a project tree. It is the one data container: listed inline in the navigation, or as the body of its own page, the same declaration drawn by the shell.

```ts
type Collection = NodeBase & {
  kind: "collection"
  noun: string                                  // "machine": "New machine", "3 machines", "Switch machine"
  show: "inline" | "own"
  items: (q: Query, target?: Ref) => Item[]     // tracked; with `remote`, already filtered and sorted for q
  remote?: boolean
  search?: { placeholder?: string } | true
  filters?: Filter[]
  sort?: SortKey[]
  groupBy?: Grouping[]
  layout?: "list" | "table" | "tiles" | "board"
  columns?: Column<Item>[]                      // section 3.1, for the table layout
  actions?: (target?) => MenuItem[]             // on the collection: New, Import, Roll out
  bulk?: () => BulkAction[]                     // on a selection
  groupActions?: (g: ItemGroup) => MenuItem[]   // on one dynamic group
  ops?: { create?(target?): void; rename?(it, label): void | Promise<void>; remove?(its): void | (() => void);
          archive?(its, on: boolean): void; pin?(it, on: boolean): void; reorder?(ids: string[]): void }
  limit?: number                                // inline: how many show before "Show N more"; default 8
  page?: Component<{ collection: CollectionState; target?: Ref }>
  layer?: Component<{ target? }>               // for a kind: with its thing
}
type Item = { id: string; label: string; icon?: string; avatar?: { name: string; src?: string }; meta?: string;
              status?: { tone: Tone; label?: string }; unread?: boolean | number; pinned?: boolean; archived?: boolean;
              dirty?: boolean; ref?: Ref; open?(): void; menu?: MenuItem[];
              fields?: Record<string, string | number | boolean | undefined>; children?: Item[] }
type Query = { text?: string; folder?: string; facets?: Record<string, string[]>; toggles?: string[];
               sort?: { key: string; dir: "asc" | "desc" } | null; group?: string }
type Filter =
  | { kind: "folder"; id: string; label: string; icon?: string; match?(it: Item): boolean }
  | { kind: "facet"; id: string; label: string; field: string; options?(): { value: string; label: string }[]; multi?: boolean }
  | { kind: "toggle"; id: string; label: string; reveals(it: Item): boolean }
type SortKey = { key: string; label: string; compare?(a: Item, b: Item): number }
type Grouping = { id: string; label: string; by(it: Item): string | undefined; order?(a: string, b: string): number }
type ItemGroup = { id: string; label: string; items: Item[] }
type BulkAction = Omit<MenuItem, "run"> & { run(items: Item[]): void }
```

- **Items** open their `ref` (or run `open` when they have no ref). `fields` hold what filters, sorting and columns read. `children` make a tree (a project's sub-projects, an agent's sub-agents); a search keeps the ancestors of a match. `status` is a live state with a tone (working, blocked, failed); `unread` a count or a dot. A pinned item comes first; an archived one is hidden unless a toggle reveals it.
- **The query** is search text, the folder, the facet values, the toggles on, the sort and the grouping. A shell draws its controls from `search`, `filters`, `sort` and `groupBy` (section 5.12); a page never draws them. The query is part of the location (`q` on the segment showing the collection), so back, forward and links restore it, and it is kept per collection (and per thing for a collection `for` a kind) across reloads. Without `remote` the kit filters, sorts and groups `items` itself; with it, `items(q)` gets the query and returns the rows to show.
- **Folders** are filters with one meaning: views of the same set, one at a time, the first the default (All, Running, Failed). A shell may draw them as rows under the collection, chips, or a strip, with their counts. A **facet** narrows by the values of one field (a host, an owner, a state). A **toggle** reveals what is hidden by default (archived projects, hidden files).
- **Grouping** cuts the items into **dynamic groups** by a field: by project, by date, by state. The groups are headings with their items, each with its `groupActions` ("New chat in this project", "Archive these"). `groupBy` lists the groupings offered; the query picks one.
- **Actions** have four levels, and the shell places each: `actions` on the collection (its first one, or `ops.create`, is its primary: the "+"), `bulk` on a selection, `groupActions` on a dynamic group, and an item's `menu` on the item (its menu button and context menu, section 3.4). `ops` are the common ones, which the kit adds to every item's menu with the same words and keys: Rename (in place), Pin, Archive, Remove (with Undo when the collection gives `restore`, else after a confirm). A collection's actions are its entry's menu too: an inline one runs them in place, an own one goes to its page first, where its `layer` draws their dialogs. With `ops.reorder` and no sort, items can be dragged into a new order.
- **`show`**: `"inline"` lists the items in the navigation itself, under the collection's heading, with its search, folders and actions: chats, pinned hosts, a thing's sessions. `"own"` makes the collection one entry that opens its own page, whose body is the collection drawn by the shell: a table with `columns` in the console, tiles in the immersive renderer, `layout` a hint for both. A collection that has more to show than its items (a summary over the list) gives `page`, drawn in place of the default body; it gets the collection's state, and the shell still draws the query and actions.
- `nav.collection(id, target?)` gives a collection's **state**: `query()`, `setQuery(patch)`, `items()` (filtered and sorted), `groups()`, `counts()` (per folder), `total()`, `selected()`, `select(ids)`, `open(item)`, `itemMenu(item)`, `actions()`, `bulk()`, `current()` (the item shown, if any). The navigation parts and a collection's `page` read it; nothing else keeps a list's filter or selection.

A page that shows something other than a set of things (a desktop, a terminal, a form, a chat transcript) stays a page.

### 5.4 Other contributions

- **panel:** `{ id, label, icon?, side?: "right" | "bottom", render: Component<{ target? }> }`, opened and closed through navigation (section 5.9).
- **command:** `{ id, label, icon?, group?, shortcut?, run(), when?(): boolean }`, actions a shell offers in its palette.
- **status item:** `{ id, align?: "start" | "end", order?, render: Component }`, drawn wherever the shell shows status.
- **widget:** `{ id, label, icon?, forms: ("card" | "line" | "chip" | "tile" | "row")[], render: Component<{ form }> }`, a small summary for dashboards. The shell picks one of the forms.

`ui.renderer()` says which renderer draws pages now, `immersive` or `console`, and is tracked: in the immersive one a page fills the stage it is given and leaves out the detail the console is there for.

### 5.5 Moves

`nav` is the same for every module:

- `nav.go(node)` starts a new location at a top-level node, or at the subject a node is in, showing it.
- `nav.open(ref, { page?, from?, as? })` shows a thing. `from` is the collection or node it is opened from (default: the current segment's). By default it drills in, except that a ref of a kind already on the stack takes that segment's spot: it is a sibling. `as` is `"push"` (always drill in), `"replace"` (swap the last segment) or `"side"`.
- `nav.setPage(id)` shows another child of the current subject or thing; `nav.putPage(n)` the n-th (section 5.6).
- `nav.setQuery(patch)` changes the query of the collection shown, replacing the location rather than adding one.
- `nav.up()`, `nav.upTo(depth)`, `nav.back()`, `nav.forward()`, `nav.jump(index)`, `nav.closeSide()`.
- `nav.openPanel(id, target?)`, `nav.closePanel()`, `nav.drillPanel(ref)`, `nav.panelBack()` (section 5.9).
- **History** keeps one entry per step down the tree. A move to the location shown adds nothing (another page or query of it replaces the entry). A move deeper, or to another top-level node, adds one. A move to a sibling, a parent or elsewhere under the same top-level node replaces the current entry, after dropping the entries before it that are not on the new location's own trail; a parent already in the history becomes the current entry again. So back leads to where the location sits in the tree, not through every sibling passed on the way.
- Reactive reads: `nav.location()`, `nav.current()`, `nav.side()`, `nav.panel()`, `nav.panelTrail()`, `nav.shown()` (what to draw: the page with its target, or the collection), and the models of sections 5.6 to 5.8: `nav.level()`, `nav.pages()`, `nav.trail()`, `nav.here()`, `nav.stops()`, `nav.panelsFor()`.
- `encodeLocation` and `decodeLocation` turn a location into a string and back, for a shell that wants URLs.

Modules move only through `nav`. They never read or write the page URL or history, and never choose how a move is shown.

### 5.6 Levels

The navigation shows one **level** at a time: the root, or the deepest subject or thing on the stack with more than one child. A subject or thing with one child shows it, and the navigation stays where it was with its entry marked. `nav.level()` gives it:

```ts
type Level = { key: string; depth: number; title?: string; icon?: string;
               up?: { label: string; go(): void };
               switcher?: { noun: string; collection: CollectionState };
               entries: Entry[] }
type Entry =
  | { kind: "page" | "subject"; id; label; icon?; badge?; current: boolean; within: boolean; key?: number; open(); menu? }
  | { kind: "section"; id; label?; fold; current: boolean; entries: Entry[] }
  | { kind: "collection"; id; label; icon?; badge?; current: boolean; within: boolean; key?: number; show; open(); state: CollectionState }
  | { kind: "set"; id; label; items: Item[]; active?: string; open(item); ops }
```

- `key` changes with the level, so a shell keeps folds and scroll per level. `depth` is the segment the level belongs to, -1 for the root. `title` and `icon` name the subject or thing; `up` leads out of it; `switcher` is the collection a thing was opened from, so the person switches to a sibling and stays on the same page.
- At the root the entries are a section `manage` (the hub's screens and what extends them), then the `apps` slot: the nodes without a group in a section `apps`, then one section per group, `group:<label>`. Inside a subject or thing they are its children, a section per group.
- `current` marks the entry shown, `within` one whose subtree holds it. An inline collection marks the item shown through its state's `current()`.
- `nav.pages()` gives the destinations of the level in order (pages, subjects and collections, sections flattened), numbered 1 to 9 as `key`. A shell binds ⌘1 to ⌘9 (Ctrl elsewhere) to them through `nav.putPage(n)`, which returns false when there is no such entry, so the key is left alone; the palette's `:` lists them. Showing another page replaces the current location (section 5.5).

### 5.7 The trail and the title

`nav.trail()` gives the location as crumbs, `{ depth, label, icon?, current, go?, noun?, siblings? }`: the top-level node, then each subject or thing on the stack, labelled by the ref's `label`, else the collection's item, else its id. `go` (unset on the current crumb) goes up to it. `siblings` is the state of the collection a thing came from; picking one switches to it, keeping its page when it is the same kind of thing. A page is not a crumb.

`nav.here()` gives `{ title, sub?, icon? }` for the title a shell shows: the page shown, with the subject or thing it is a page of as `sub` when there are several pages. On a phone the trail collapses to a back button and the title.

### 5.8 History stops

Every location in the history is a **stop**. `nav.stops(limit = 10)` gives `{ behind, ahead }`, nearest first, each `{ index, label, icon?, go() }`, for the menus of back and forward buttons. A shell binds ⌘[ and ⌘] (Ctrl elsewhere), Alt+← and Alt+→ outside text, and the mouse's back and forward buttons to `nav.back()` and `nav.forward()`; `bindNavKeys(nav, target?)` binds these and the page keys, and returns the disposer. `nav.save()` gives the last 50 stops as a string and `nav.load(s)` restores them.

### 5.9 Drill panels

A panel can follow links without leaving the location: `nav.openPanel(id, target?)` opens it about a thing, `nav.drillPanel(ref)` moves it on to a linked thing, and `nav.panelBack()` returns. `nav.panelTrail()` is the things it went through and `nav.panelTarget()` the last, which the panel's `render` gets as `target`. A panel's drill is not a history stop, and closing the panel forgets it. `nav.panelsFor()` lists the panels a shell offers beside the current page: all but those the page `covers`. A shell offers them in its palette, and a page or an action opens one; a panel closes with Escape or its close button. No shell draws a rail of panel buttons.

### 5.10 Keys and the Esc stack

Both renderers bind the keys of section 5.8 with `bindNavKeys`. The console adds Ctrl+K (⌘K on a Mac) for the command palette; Ctrl+B swaps the renderers. Ctrl+Shift+P (⌘⇧P) opens the palette in the console, the immersive renderer and on a phone, and the console's header has a Search button for it.

Keys go to the field first:

- When focus is in a text field, a select or an editable (`contenteditable`), the shell takes only keys a field does not use. Ctrl+K, Ctrl+B, Ctrl+1 to Ctrl+9, Ctrl+[ and Ctrl+], and the Alt and plain keys of 5.8 are the field's there; an editor uses Ctrl+K for links and Ctrl+B for bold. Ctrl+Shift+P is the one shell key that works in a field. `typingIn(target)` tells a module's own key handler the same.
- A key that a menu, a dialog or an editor handled never also triggers a shell action. A shell takes no action on a key event, Escape included, when `keyTaken(event)` is true: its `defaultPrevented` is set, it is part of a composition, it started inside a menu or a dialog, or a menu, a sheet or a modal dialog (a flow too) is open over the page. A shell checks the event, not where focus is. `bindNavKeys`, both renderers, the Esc stack and the app switcher (Ctrl+.) all check it.
- The shells listen on `window` in the bubble phase and ignore a key event whose `defaultPrevented` is set. A module's editor or view claims a key by calling `preventDefault()` in its own handler, which runs first. What a shell opens beside the page, such as a panel or the side segment, goes on the **Esc stack** with `escLayer(close)`, which returns the function that takes it off: Escape closes the newest layer only, and only when nothing else took the key first.

### 5.11 The hub, its settings and who is signed in

**The hub's name.** A shell shows the hub by name. Without one it says "Sparrow" (or, for a saved remote hub, the name it was saved under). A hub names itself in one of two ways, the first one present winning: a module of one of the hub's own facets (never one whose facet carries a `<peer-id>/` prefix) provides the capability `sparrow.hub.name`, a string, with `host.provide("sparrow.hub.name", name)`, and withdraws it with the disposer; or `Welcome.props.name`, a string. The shell trims the name and shows at most 64 characters of it.

**The app's settings.** A client with settings of its own (the desktop app's sign-in, trusted publishers, display) offers them to modules as the capability `sparrow.app.settings`, so a hub with a settings page of its own can show them there, as a level next to the hub's:

- `list()` gives each setting as `{key, title, description?, category, kind, options?, value, placeholder?, restart?}`. `kind` is `boolean`, `enum` (with `options` of `{value, label}`), `integer` or `text`; `restart` says the change takes effect after the client restarts.
- `set(key, value)` stores one, and rejects with what is wrong with the value.
- `onChange(cb)` calls back after a change and gives a disposer; `file`, when present, is where the client keeps them.

These values stay on the device: a module shows and sets them, and never sends them to the hub. A module that shows them provides `sparrow.app.settings.view`, a function that opens its settings page at that level, and the client's own settings page then points there.

**Who is signed in.** A hub tells a person who it took them to be: its `Welcome.props.principal` is the principal it authenticated, such as `user:3f2a…`. It sends this to people only, never to its nodes. A shell shows the principal, and falls back to what it knows itself (a desktop's local principal) when the hub sends none. A module of one of the hub's own facets may describe the person with the capability `sparrow.hub.user`, `{principal, name?, handle?, avatar?}`, all strings, and withdraw it with the disposer. `avatar` is an `https:`, `data:image/`, `blob:` or same-origin URL. The shell shows the name and avatar in place of the principal. It ignores a description whose `principal` differs from `Welcome.props.principal`, trims `name` and `handle` to 64 characters, and drops any other avatar URL.

The client draws its own screens as React components that load what they show when they mount and again when the shell refreshes, keeping what they showed meanwhile; `renderOverview(el, ctx)` and the other `render*` functions mount one into an element for code that has its own DOM.

### 5.12 The navigation parts

A shell draws navigation only through these parts. Each takes a `form` that says where it is drawn; a custom shell or style overrides them, and branches on `form` where it wants a renderer of its own.

| Part | Props | Draws |
|---|---|---|
| `sparrow.nav-level@1` | `level: Level`, `form: "sidebar" \| "rail" \| "home" \| "drawer"`, `label?` | The level: its head (`title`, `up`, `switcher`), then its entries through the parts below. `sidebar`: the console's list of rows under section headings. `rail`: icon tiles at the start edge, each section a box that folds into one tile, the least recently used folding first when they do not all fit (section 8.1). `home`: a shelf of tiles per section, and an inline collection as a shelf of its own under its name, with its latest items up to `limit` and its primary action as the last tile. `drawer`: the sidebar in a sheet on a phone. |
| `sparrow.nav-section@1` | `entry`, `form`, `children` | A section: its heading and, when `fold` allows, its fold. A section holding the entry shown does not fold. |
| `sparrow.nav-entry@1` | `entry` (a page, subject or collection with `show: "own"`), `form` | One destination: a row (with its badge and its `menu` behind a button and as its context menu), a tile, a rail tile. |
| `sparrow.nav-collection@1` | `entry` (a collection with `show: "inline"`), `form` | The collection in the navigation: its heading with its primary action and the rest in a menu, its search and folders when it has them, its dynamic groups with their actions, its items through `nav-item`, "Show N more" past `limit` (the item shown always shows). |
| `sparrow.nav-item@1` | `item`, `state`, `form`, `depth?` | One item: its mark (icon, avatar), label, `meta`, `status`, `unread`; selected while shown; its menu (item menu plus `ops`) behind a button and as its context menu; Rename in place. |
| `sparrow.nav-set@1` | `entry` (a set), `form` | The working set: a strip of tabs (`dirty` dot, `status`, a close button, drag to reorder), or a list in a narrow form. |
| `sparrow.collection@1` | `state`, `form: "table" \| "tiles" \| "list" \| "board"` | A collection as a page's body: its query bar, then the items (a `Table` with the collection's `columns`, tiles, or rows), the dynamic groups as headings with their actions, and while items are selected a bar of `bulk` actions. Draws `loading`, `error` and `empty` as section 3.5 says. |
| `sparrow.collection-query@1` | `state`, `form: "bar" \| "compact"` | The query's controls: the search field, the folders with their counts, the facets and toggles behind a Filter menu, the sort and the grouping. |

The trail (`sparrow.trail@1`) and history arrows (`sparrow.history-arrows@1`) are the other two, section 3.

**The console** draws the history arrows and the trail in its head with, at its end, the actions of the page shown, Search and the swap to the immersive renderer. Its sidebar starts with a line naming the hub and its status, then `nav-level` in the `sidebar` form. A collection shown draws through `sparrow.collection@1` as a table. It starts on the first destination, the hub's overview; at home (nothing open) its main view is the root level in the `home` form.

**The immersive renderer** draws back and the way here at the start of its bar, `nav.here()` in the middle and the page's actions at the end (a menu on a phone). Home is the root level in the `home` form; inside a subject or thing the level is a `rail` at the start edge; a collection shown is tiles. Section 8.1 has the rest.

The console has one place for hubs: Settings, under Hubs, lists this computer and the saved hubs, and switches, adds, renames, signs out of and forgets them. No sidebar list, header button or key switches hubs; the palette's Hubs command opens Settings.

## 6. Choosing the shell

The top-level schema annotation `web.ui.shell` (core section 9.4) names the module, by `id`, that has shell rank in section 2.3. It is a top-level annotation because client-wide settings come from the hub, never from a facet. Without it, only the client's own code has shell rank. A shell module typically mounts into the element its host offers it and mounts the overlay outlet there.

## 7. Server-driven UI (reserved)

A later version will let a server describe UI as data: a tree of nodes `{ part, props, children }` that a client-side module renders through the parts of section 2, limited to `sparrow.*` and the parts of the facet that sent it. Nothing in this version defines that format.

## 8. Tokens and themes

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

The person's **appearance** is a theme (`system`, `light` or `dark`; unset leaves the page's own), an accent colour, multipliers for the radius and density tokens, and icon labels: a name under each tile of the immersive rail, as desktop icons have (`data-icon-labels` on the document element). `appearance()` gives the page's, kept on the device and applied to the document element as `data-theme` and token overrides; the shell applies it when it mounts, and the client's Settings screen shows `AppearanceSettings`.

### 8.1 Phones

A window up to 720px wide, or a touch screen in landscape under 500px tall, is laid out as a **phone**. The client sets `data-phone` on the document element while it is one, and the density and type tokens take the phone's values (`--sp-phone-*`: taller rows, 15px body text, 16px in fields, hit areas of at least 44px). Safe areas come from `--sp-safe-top`, `--sp-safe-bottom`, `--sp-safe-left` and `--sp-safe-right`.

- **Overlays** (dialogs, menus, selects, popovers, date pickers) present as bottom sheets on a phone. Context menus stay by the finger with taller rows, and confirm and prompt stay centred.
- **The immersive shell** is the shell on a phone, whatever was chosen before, including a console window made narrower than a phone (it goes back to the console when widened). There is no rule that picks the console by width.
  - One bar at the top: back (a menu button at home), `nav.here()` in the middle (on a thing with several pages, the page over the thing's name), and at the end the actions of what is shown: the page's `actions`, or a collection's actions with its primary one as a button, in a menu on a phone. A thing's own actions are in its record head (`sparrow.actions@1`, drawn by its page) and its context menu. No page draws a heading of its own under the bar. There are no panel buttons; panels open from the palette (section 5.9).
  - Home is the root level in the `home` form (section 5.12): a shelf of tiles per section, an inline collection as a shelf of its own, the hub's screens last. A collection shown is tiles, each opening its thing, its menu its context menu, with the query in the bar's search.
  - Inside a subject or a thing with several children, the level is a rail of icon tiles at the start edge, one per entry in its order: one click or tap each, the one shown filled (`--sp-active`), its name and section in a tooltip with its number key (1 to 9). Each section is a box of its tiles under a handle that folds it into one tile showing its first icons; that tile opens it again, and is marked while it holds the page shown. When the boxes do not all fit, the section used least recently folds, then the next, until they fit; one just opened stays open. Room coming back opens nothing by itself. Picking a page of a folded section (a number key, the palette) opens it by the same rule. Arrows move along the rail and show the page focused. An inline collection on the rail is a box of its items' tiles with its primary action. With Appearance > Icon labels each tile has its name under it. On a phone the rail is a row of tiles under the bar.
  - Off a phone the bar is the same, with the way here after back: each crumb above the one shown, as links. The logo and a button to the console show at home only. A page's own tools (`ViewRail` with `RailButton`) sit on a rail at the end edge, which is gone when the page has none.
  - The menu button opens the level in the `drawer` form, from the start edge. Picking an entry closes it. Hubs are switched in Settings (section 5.12), not here.
  - There is no bar at the bottom. Search is a button at the end of the top bar, and opens the command palette, full screen, with a Cancel button.
  - Drilling in pushes the new screen in from the side and going up pops it back. A swipe from the left edge goes back, and a long press opens what a right click would.
  - A panel opens as a bottom sheet that rests at 60% and can be pulled to full height. Off a phone the immersive shell opens it as a sheet at the end edge.
  - The hub's screens fill the width: no card around them, tables as lists.
- Nothing is revealed by hover alone on a touch screen.

### 8.2 The playground

The web client serves a playground at `/playground/` (and `npm run playground` in `packages/ui/` serves it alone): a page for every `sparrow.*@1` part with its props, both themes, token overrides, a phone-width frame, and both shells on an in-memory hub. A module adds pages of its own by registering parts named `<namespace>.playground.<page>@<major>`; the playground lists them under Modules and draws each with no props.
